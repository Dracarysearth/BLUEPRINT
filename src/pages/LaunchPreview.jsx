import React, { useEffect, useState } from 'react';
import { Panel, SectionTitle, Button, Status, EmptyState } from '../components/Primitives.jsx';
import Icon from '../components/Icons.jsx';
import { CHAIN_ID } from '../lib/ammora.js';

function formatBytes(data) {
  return typeof data === 'string' && data.startsWith('0x') ? Math.max(0, (data.length - 2) / 2) : '—';
}

function raw(value) {
  if (value === null || value === undefined) return 'Not Exposed';
  return typeof value === 'bigint' ? value.toString() : String(value);
}

function safeJson(value) {
  return JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? item.toString() : item, 2);
}

function resultTitle(status) {
  const labels = {
    confirmed: 'Launch Confirmed',
    failed: 'Transaction Reverted',
    pending: 'Transaction Submitted',
    confirmed_unreconciled: 'Receipt Needs Review',
  };
  return labels[status] || 'Transaction Status';
}

export default function LaunchPreview({ preview, walletAddress, walletChainId, onNavigate, onConnect, onSimulate, onExecute, busy, error, result }) {
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    // Wallet identity, network or payload changes invalidate the confirmation.
    setConfirmed(false);
  }, [
    preview?.configHash,
    preview?.form?.name,
    preview?.form?.symbol,
    preview?.form?.metadataURI,
    walletAddress,
    walletChainId,
  ]);

  // The simulation runs by itself as soon as the page opens with a connected wallet on the right network, so
  // nobody has to find a separate button. A failed run is not repeated automatically.
  useEffect(() => {
    if (!preview || preview.simulation !== 'not-run' || !walletAddress || walletChainId !== CHAIN_ID || busy || result?.hash) return;
    onSimulate();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, walletAddress, walletChainId]);

  if (!preview) {
    return (
      <div className="page-stack">
        <SectionTitle kicker="TRANSACTION REVIEW / 04" title="Transaction Review" description="Your launch review will appear here after you create a token in Token Studio." />
        <Panel>
          <EmptyState icon="preview" title="No Transaction Prepared">Open Token Studio, fill in your token and press Create My Token. The transaction details will appear here before your wallet opens.</EmptyState>
          <div className="center-action"><Button onClick={() => onNavigate('token')}>Go to Token Studio</Button></div>
        </Panel>
      </div>
    );
  }

  const value = preview.transaction?.value ?? 0n;
  const data = preview.transaction?.data;
  const config = preview.config || {};
  const liquidity = config.liquidityDistribution || {};
  const rightNetwork = walletChainId === CHAIN_ID;
  const submitted = Boolean(result?.hash);
  const canSign = Boolean(walletAddress && rightNetwork && preview.simulation === 'passed' && confirmed && !busy && !submitted);

  // The wallet prompt only opens once every requirement is met, so list whatever is still missing.
  const missing = [];
  if (!walletAddress) missing.push('Connect your wallet.');
  else if (!rightNetwork) missing.push('Switch your wallet to GIWA Sepolia (chain ' + CHAIN_ID + ').');
  if (preview.simulation === 'failed') missing.push('The check failed. Fix the reported problem and run it again.');
  else if (preview.simulation !== 'passed') missing.push(busy ? 'Wait for the automatic check to finish.' : 'Run the transaction check and wait until it passes.');
  if (!confirmed) missing.push('Tick the confirmation checkbox.');

  return (
    <div className="page-stack">
      <SectionTitle kicker="TRANSACTION REVIEW / 04" title="Review Your Launch" description="Check the details, then confirm in your wallet. Nothing is sent before you approve it there." right={<Status tone={preview.simulation === 'passed' ? 'success' : 'warning'}>{preview.simulation === 'passed' ? 'Check Passed' : 'Check Pending'}</Status>} />
      {result && (
        <div className={'result-banner result-' + result.status}>
          <Icon name={result.status === 'confirmed' ? 'check' : result.status === 'failed' ? 'close' : 'clock'} size={18} />
          <div>
            <strong>{resultTitle(result.status)}</strong>
            <span>{result.message || (result.tokenAddress ? 'The SDK event matched the reviewed Config. Token and curve addresses were taken from the canonical receipt.' : 'The transaction is not yet fully reconciled.')}</span>
            {result.tokenAddress && <div className="result-addresses"><span>Token <b className="mono">{result.tokenAddress}</b></span><span>Curve <b className="mono">{result.curveAddress}</b></span></div>}
          </div>
        </div>
      )}
      <div className="review-grid">
        <div className="page-stack">
          <Panel eyebrow="TOKEN / REVIEWED IDENTITY" title={preview.form.name}>
            <div className="review-token-row">
              {preview.form.logoUrl
                ? <img className="logo-preview" src={preview.form.logoUrl} alt="Token logo" referrerPolicy="no-referrer" />
                : <div className="review-token-mark">{String(preview.form.symbol || 'AB').slice(0, 2).toUpperCase()}</div>}
              <div><strong>{preview.form.name} <span className="muted">({preview.form.symbol})</span></strong><small>{preview.form.metadataURI}</small></div>
            </div>
            <div className="review-data-grid">
              <div><small>Token Decimals</small><strong>{preview.tokenDecimals}</strong></div>
              <div><small>Creator</small><strong className="mono">{walletAddress || 'Connect Wallet'}</strong></div>
              <div><small>Selected Config</small><strong>#{preview.configId}</strong></div>
            </div>
            <div className="inline-warning">Ammora V4 uses the selected Config's immutable launch economics for supply and fees; this application does not override them.</div>
          </Panel>
          <Panel eyebrow="TRANSACTION / BUILT BY SDK" title="Transaction Details">
            <div className="target-card">
              <div><small>Contract Target</small><strong className="mono">{preview.factory}</strong></div>
              <div><small>Native Value</small><strong className="mono">{String(value)} wei</strong></div>
              <div><small>Transaction Data Size</small><strong className="mono">{formatBytes(data)} bytes</strong></div>
              <div><small>Token Approvals</small><strong>No ERC-20 Approval Included</strong></div>
              <div><small>Prepared at Snapshot</small><strong className="mono">Block {preview.blockNumber}</strong></div>
            </div>
            <details className="raw-details"><summary>Inspect the SDK Transaction Payload <Icon name="chevron" size={15} /></summary><pre>{JSON.stringify({ to: preview.factory, data, value: String(value) }, null, 2)}</pre></details>
          </Panel>
          <Panel eyebrow="POLICY / IMMUTABLE CONFIG" title="Config Identity">
            <div className="readout-line"><span>Config ID</span><strong>#{preview.configId}</strong></div>
            <div className="readout-line"><span>Config Hash</span><strong className="mono hash-wrap">{String(preview.configHash)}</strong></div>
            <div className="readout-line"><span>Deployment</span><strong>GIWA Auto-Route V4 · Chain {CHAIN_ID}</strong></div>
            <div className="readout-line"><span>Pool Creation Fee</span><strong className="mono">{preview.poolCreationFee} wei</strong></div>
            <div className="readout-line"><span>Quote Token</span><strong className="mono">{raw(config.quoteToken)}</strong></div>
            <div className="readout-line"><span>Config Owner</span><strong className="mono">{raw(preview.identity?.owner)}</strong></div>
            <div className="readout-line"><span>Fee Claimer</span><strong className="mono">{raw(preview.identity?.feeClaimer)}</strong></div>
            <div className="readout-line"><span>Migration Model</span><strong>{Number(config.migrationMode) === 0 ? 'Concentrated (0)' : 'Not Supported Here'}</strong></div>
            <div className="readout-line"><span>Migration Quote Threshold</span><strong className="mono">{raw(config.migrationQuoteThreshold)}</strong></div>
            <div className="readout-line"><span>Migration Base Threshold</span><strong className="mono">{raw(config.migrationBaseThreshold)}</strong></div>
            <div className="readout-line"><span>Cliff Fee</span><strong>{raw(config.cliffFeeBps)} bps</strong></div>
            <div className="readout-line"><span>Creator Share</span><strong>{raw(config.creatorShareOfNonProtocolBps)} bps</strong></div>
            <div className="readout-line"><span>Partner Recipient</span><strong className="mono hash-wrap">{raw(config.partnerRecipient)}</strong></div>
            <div className="readout-line"><span>Liquidity Partner</span><strong className="mono hash-wrap">{raw(liquidity.partner)}</strong></div>
            <div className="readout-line"><span>Leftover Receiver</span><strong className="mono hash-wrap">{raw(config.leftoverReceiver)}</strong></div>
            <div className="readout-line"><span>LP Permanent Locks</span><strong>Partner {raw(liquidity.partnerPermanentLockedBps)} bps · Creator {raw(liquidity.creatorPermanentLockedBps)} bps</strong></div>
            <div className="readout-line"><span>Supported Pre-Launch Checks</span><strong>WETH · Base Threshold 0 · Positive Quote Threshold</strong></div>
            <div className="readout-line"><span>Runtime Code Checks</span><strong>{preview.deploymentVerification?.runtimeContractsVerified ?? '—'} Contracts</strong></div>
            <div className="readout-line"><span>Explorer Source Checks</span><strong>{preview.deploymentVerification?.explorer?.length ?? '—'} Addresses Checked Separately</strong></div>
            <div className="readout-line"><span>Runtime Snapshot</span><strong className="mono">Block {preview.deploymentVerification?.blockNumber ?? preview.blockNumber} · {preview.deploymentVerification?.slot ?? 'auto-route'}</strong></div>
            <details className="raw-details">
              <summary>Inspect the Complete SDK Config <Icon name="chevron" size={15} /></summary>
              <pre>{safeJson(config)}</pre>
            </details>
            <div className="inline-success">
              The implemented pre-sign checks passed for this Config snapshot: the supported GIWA WETH quote path, migrationBaseThreshold = 0, positive total and quote thresholds, and Concentrated migration mode. These checks are repeated before signing, but they are not a full graduation-readiness certification.
            </div>
            <div className="inline-warning">
              These checks do not prove that the full migration will succeed, and this review does not calculate all destination-liquidity economics. Final fill, migration, pool swaps and fee claims are separate transactions in the Launchpad workspace.
            </div>
          </Panel>
        </div>
        <aside className="page-stack">
          <Panel eyebrow="CONFIRM" title="Create Your Token">
            <div className="checklist">
              <div className="checklist-item"><Status tone={walletAddress ? 'success' : 'warning'}>{walletAddress ? 'Ready' : 'Required'}</Status><span>Wallet connected: {walletAddress ? walletAddress.slice(0, 8) + '…' : 'not connected'}.</span></div>
              <div className="checklist-item"><Status tone={rightNetwork ? 'success' : 'warning'}>{rightNetwork ? 'Ready' : 'Required'}</Status><span>Wallet network is {rightNetwork ? 'GIWA Sepolia' : 'not GIWA Sepolia'}.</span></div>
              <div className="checklist-item"><Status tone="success">Passed</Status><span>Config checked on-chain: {preview.deploymentVerification?.runtimeContractsVerified ?? 0} runtime contracts and {preview.deploymentVerification?.explorer?.length ?? 0} Explorer sources verified.</span></div>
              <div className="checklist-item"><Status tone={preview.simulation === 'passed' ? 'success' : preview.simulation === 'failed' ? 'danger' : 'warning'}>{preview.simulation === 'passed' ? 'Passed' : preview.simulation === 'failed' ? 'Failed' : 'Checking'}</Status><span>The transaction was tested on a public RPC before your wallet opens.</span></div>
            </div>
            {!walletAddress && <Button block onClick={onConnect} variant="secondary" icon="wallet">Connect Your Wallet</Button>}
            {walletAddress && !rightNetwork && <div className="inline-warning">Switch your wallet to GIWA Sepolia before continuing.</div>}
            {error && <div className="inline-error" role="alert">{error}</div>}
            {(preview.simulation === 'failed' || !rightNetwork) && walletAddress && (
              <Button block variant="secondary" onClick={onSimulate} disabled={!rightNetwork || busy || submitted} icon="shield">{busy ? 'Checking…' : 'Run the Check Again'}</Button>
            )}
            <label className="confirmation-check">
              <input type="checkbox" checked={confirmed} disabled={submitted} onChange={(event) => setConfirmed(event.target.checked)} />
              <span>I have reviewed the token, the Config and the transaction. I understand this creates a token on the GIWA Sepolia test network and that this app does not certify the Config's economics.</span>
            </label>
            {submitted
              ? <Button block onClick={() => onNavigate('activity')} icon="activity">View Activity</Button>
              : <Button block onClick={onExecute} disabled={!canSign} icon="wallet">{busy ? 'Working…' : 'Confirm in Wallet'}</Button>}
            {!submitted && !canSign && !busy && missing.length > 0 && (
              <div className="inline-warning" role="status">
                <strong>Before your wallet can open:</strong>
                {missing.map((item) => <div key={item}>• {item}</div>)}
              </div>
            )}
            {busy && !submitted && <div className="inline-success" role="status">Checking the Config on-chain before your wallet opens. This can take 10–30 seconds on the public RPC. Keep this tab open.</div>}
            <p className="fine-print">This transaction creates the token and its pre-graduation curve only. Trading, final fill, migration, ARL pool swaps and fee claims are separate wallet transactions in the Launchpad workspace, available after the launch is confirmed. This application never requests or stores private keys. Do not submit again while an earlier transaction is pending or awaiting reconciliation.</p>
            <p className="fine-print"><a href="https://docs.ammora.org/guides/launchpad" target="_blank" rel="noreferrer">Read the Official Ammora SDK Launchpad Guide</a></p>
          </Panel>
        </aside>
      </div>
    </div>
  );
}
