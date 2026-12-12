import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, EmptyState, Field, Panel, SectionTitle, Status } from '../components/Primitives.jsx';
import Icon from '../components/Icons.jsx';
import LiquidityLab from './LiquidityLab.jsx';
import {
  claimConcentratedPositionFees,
  claimFeeVault,
  createNewConfig,
  discoverRecentLaunches,
  executeCurveMigration,
  executeCurveSwap,
  executeFinalCurveFill,
  formatCurveAmount,
  inspectCurve,
  previewNewConfig,
  quoteGraduatedPool,
  readFeeVaultClaimable,
  executeGraduatedPoolSwap,
  quoteCurveInput,
} from '../lib/launchpad.js';
import { shortAddress } from '../lib/wallet.js';

const statusLabel = { 0: 'Uninitialized', 1: 'Active', 2: 'Ready to Migrate', 3: 'Migrated' };

export default function Launchpad({ configReview, onNavigate, walletAddress, walletChainId, onConnect }) {
  const [section, setSection] = useState('terminal');
  const [templateId, setTemplateId] = useState('');
  const [saleSupply, setSaleSupply] = useState('');
  const [quoteThreshold, setQuoteThreshold] = useState('');
  const [configPreview, setConfigPreview] = useState(null);
  const [feeTokenAddress, setFeeTokenAddress] = useState('0x4200000000000000000000000000000000000006');
  const [feeClaimable, setFeeClaimable] = useState(null);
  const [lpPoolAddress, setLpPoolAddress] = useState('');
  const [lpTokenId, setLpTokenId] = useState('');
  const [poolSide, setPoolSide] = useState('buy');
  const [poolAmount, setPoolAmount] = useState('0.001');
  const [poolQuote, setPoolQuote] = useState(null);
  const [launches, setLaunches] = useState([]);
  const [scanWarnings, setScanWarnings] = useState([]);
  const [scanBlock, setScanBlock] = useState('');
  const [scanning, setScanning] = useState(false);
  const [curveAddress, setCurveAddress] = useState('');
  const [snapshot, setSnapshot] = useState(null);
  const [amount, setAmount] = useState('0.001');
  const [side, setSide] = useState('buy');
  const [quote, setQuote] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const refreshLaunches = useCallback(async () => {
    setScanning(true);
    setScanWarnings([]);
    try {
      const result = await discoverRecentLaunches();
      setLaunches(result.items);
      setScanWarnings(result.warnings);
      setScanBlock(result.head);
    } catch (cause) {
      setError(cause?.shortMessage || cause?.message || 'Your launches could not be loaded.');
    } finally {
      setScanning(false);
    }
  }, []);

  // Only the connected wallet's own launches are listed. Nothing is scanned until a wallet is connected, and
  // switching or disconnecting the wallet clears the list.
  useEffect(() => {
    if (walletAddress) {
      void refreshLaunches();
    } else {
      setLaunches([]);
      setScanWarnings([]);
      setScanBlock('');
    }
  }, [walletAddress, refreshLaunches]);

  const myLaunches = useMemo(() => (walletAddress
    ? launches.filter((item) => String(item.creator || '').toLowerCase() === walletAddress.toLowerCase())
    : []), [launches, walletAddress]);

  const loadCurve = useCallback(async (value) => {
    setBusy(true);
    setError('');
    setMessage('');
    setQuote(null);
    setSnapshot(null);
    try {
      const result = await inspectCurve(value);
      setCurveAddress(value);
      setSnapshot(result);
    } catch (cause) {
      setError(cause?.shortMessage || cause?.message || 'Curve inspection failed.');
    } finally {
      setBusy(false);
    }
  }, []);

  const currentStatus = snapshot ? Number(snapshot.state.status) : null;
  const canTrade = currentStatus === 1 && walletAddress && walletChainId === 91342;
  const progress = snapshot?.progress;

  const requestQuote = async () => {
    if (!snapshot) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await quoteCurveInput(snapshot, side, amount);
      setQuote(result);
    } catch (cause) {
      setQuote(null);
      setError(cause?.shortMessage || cause?.message || 'A fresh executable quote could not be generated.');
    } finally {
      setBusy(false);
    }
  };

  const submitTrade = async () => {
    if (!snapshot || !walletAddress || walletChainId !== 91342 || quote?.kind === 'graduation-boundary') return;
    setBusy(true);
    setError('');
    setMessage('');
    setQuote(null);
    try {
      const result = await executeCurveSwap(snapshot, side, amount, walletAddress);
      if (result.status === 'reverted') {
        setMessage('The transaction was mined but reverted. No successful swap is recorded.');
      } else {
        setMessage('Swap confirmed in block ' + result.blockNumber + '. Receipt-verified output: ' +
          formatCurveAmount(result.amountOut, result.outputDecimals) + ' ' + result.outputSymbol +
          '. Input consumed: ' + formatCurveAmount(result.amountIn, side === 'sell' ? snapshot.baseDecimals : snapshot.quoteDecimals) +
          '. Unspent input: ' + formatCurveAmount(result.amountLeft, side === 'sell' ? snapshot.baseDecimals : snapshot.quoteDecimals) +
          '. Fee: ' + formatCurveAmount(result.fee, side === 'sell' ? snapshot.baseDecimals : snapshot.quoteDecimals) + '.' +
          (result.wrapped ? ' ' + formatCurveAmount(result.wrapped, snapshot.quoteDecimals) + ' ETH was wrapped into WETH first.' : ''));
      }
    } catch (cause) {
      setError(cause?.shortMessage || cause?.message || 'Swap failed before confirmation.');
    } finally {
      setBusy(false);
    }
  };

  const submitFinalFill = async () => {
    if (!snapshot || !walletAddress || walletChainId !== 91342 || side !== 'buy' || quote?.kind !== 'graduation-boundary') return;
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await executeFinalCurveFill(snapshot, amount, walletAddress);
      if (result.status === 'reverted') {
        setMessage('Final-fill transaction reverted. The curve was not advanced by this transaction.');
      } else if (result.status === 'confirmed_unreconciled') {
        setMessage(result.message + ' Transaction ' + result.hash);
      } else {
        const confirmationMessage = 'Final fill confirmed. Consumed ' + formatCurveAmount(result.consumedAmountIn, result.quoteDecimals) + ' ' + result.quoteSymbol +
          '; unused input refunded: ' + formatCurveAmount(result.amountLeft, result.quoteDecimals) + ' ' + result.quoteSymbol +
          '; output: ' + formatCurveAmount(result.amountOut, result.baseDecimals) + ' ' + result.baseSymbol +
          '. Transaction ' + result.hash;
        setQuote(null);
        await loadCurve(snapshot.curveAddress);
        setMessage(confirmationMessage);
      }
    } catch (cause) {
      setError(cause?.shortMessage || cause?.message || 'Final fill failed before confirmation.');
    } finally { setBusy(false); }
  };

  const migrate = async () => {
    if (!snapshot || !walletAddress || walletChainId !== 91342) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await executeCurveMigration(snapshot, walletAddress);
      if (result.status === 'reverted') {
        setMessage('Migration transaction reverted. No pool is marked as created.');
      } else if (result.status === 'already_migrated') {
        setMessage('This curve is already migrated. Canonical pool: ' + result.canonicalPool);
      } else if (result.status === 'confirmed_unreconciled') {
        setMessage(result.message + ' Transaction: ' + result.hash);
      } else {
        setMessage('Migration confirmed. Canonical pool: ' + result.canonicalPool);
      }
      await loadCurve(snapshot.curveAddress);
    } catch (cause) {
      setError(cause?.shortMessage || cause?.message || 'Migration could not be completed.');
    } finally {
      setBusy(false);
    }
  };

  const buildConfigPreview = async () => {
    if (!walletAddress || walletChainId !== 91342) {
      setError('Connect a wallet on GIWA Sepolia to preview a Config with its immutable owner address.');
      return;
    }
    setBusy(true); setError(''); setMessage(''); setConfigPreview(null);
    try {
      const result = await previewNewConfig({ templateId, saleSupplyText: saleSupply, quoteThresholdText: quoteThreshold, owner: walletAddress });
      setConfigPreview(result);
      setMessage('SDK validation and economic reconciliation passed at confirmed block ' + result.blockNumber + '. This is a preview; no Config has been created yet.');
    } catch (cause) {
      setError(cause?.shortMessage || cause?.message || 'Config preview failed.');
    } finally { setBusy(false); }
  };

  const submitConfig = async () => {
    if (!configPreview || !walletAddress || walletChainId !== 91342) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await createNewConfig(configPreview, walletAddress);
      if (result.status === 'reverted') {
        setMessage('Config creation transaction reverted. No Config is recorded as created.');
      } else {
        setMessage('New Config #' + result.configId + ' created and verified against Registry storage. Hash: ' + result.configHash);
        setConfigPreview(null);
      }
    } catch (cause) {
      setError(cause?.shortMessage || cause?.message || 'Config creation failed before confirmation.');
    } finally { setBusy(false); }
  };

  const checkFeeClaimable = async () => {
    if (!walletAddress || walletChainId !== 91342) return;
    setBusy(true); setError(''); setFeeClaimable(null);
    try {
      const result = await readFeeVaultClaimable(feeTokenAddress, walletAddress);
      setFeeClaimable(result);
      setMessage(result.claimable > 0n
        ? 'FeeVault reports a claimable balance at confirmed block ' + result.blockNumber + '.'
        : 'No claimable balance for this fee token and wallet at the reviewed block.');
    } catch (cause) {
      setError(cause?.shortMessage || cause?.message || 'FeeVault balance could not be read.');
    } finally { setBusy(false); }
  };

  const submitFeeClaim = async () => {
    if (!walletAddress || !feeClaimable || feeClaimable.claimable <= 0n) return;
    setBusy(true); setError('');
    try {
      const result = await claimFeeVault(feeTokenAddress, walletAddress);
      setMessage(result.status === 'confirmed'
        ? 'FeeVault claim confirmed: ' + formatCurveAmount(result.paid, result.decimals) + ' ' + result.symbol + '. Transaction ' + result.hash
        : 'FeeVault claim reverted. Transaction ' + result.hash);
      setFeeClaimable(null);
    } catch (cause) {
      setError(cause?.shortMessage || cause?.message || 'FeeVault claim failed.');
    } finally { setBusy(false); }
  };

  const requestPoolQuote = async () => {
    if (!snapshot || !walletAddress) return;
    setBusy(true); setError(''); setPoolQuote(null);
    try {
      const result = await quoteGraduatedPool(snapshot, poolSide, poolAmount, walletAddress);
      setPoolQuote(result);
    } catch (cause) {
      setError(cause?.shortMessage || cause?.message || 'ARL pool quote failed.');
    } finally { setBusy(false); }
  };

  const submitPoolTrade = async () => {
    if (!snapshot || !walletAddress || walletChainId !== 91342) return;
    setBusy(true); setError(''); setPoolQuote(null);
    try {
      const result = await executeGraduatedPoolSwap(snapshot, poolSide, poolAmount, walletAddress);
      setMessage('ARL swap confirmed. Receipt output: ' +
        (result.amountReceived === null ? 'not available' : formatCurveAmount(result.amountReceived, result.outputDecimals)) +
        ' ' + result.outputSymbol + '. Transaction ' + result.hash);
    } catch (cause) {
      setError(cause?.shortMessage || cause?.message || 'ARL swap failed.');
    } finally { setBusy(false); }
  };

  const submitLpClaim = async () => {
    if (!walletAddress || walletChainId !== 91342) return;
    setBusy(true); setError('');
    try {
      const result = await claimConcentratedPositionFees(lpPoolAddress || snapshot?.state?.canonicalPool, lpTokenId, walletAddress);
      setMessage(result.status === 'confirmed'
        ? 'ARL LP fees claimed. ' + formatCurveAmount(result.baseAmount, result.baseDecimals) + ' ' + result.baseSymbol +
          ' and ' + formatCurveAmount(result.quoteAmount, result.quoteDecimals) + ' ' + result.quoteSymbol +
          '. Payout went to the NFT owner. Transaction ' + result.hash
        : 'LP fee claim reverted. Transaction ' + result.hash);
    } catch (cause) {
      setError(cause?.shortMessage || cause?.message || 'ARL LP fee claim failed.');
    } finally { setBusy(false); }
  };

  const progressLabel = useMemo(() => {
    if (!progress) return '—';
    return Math.min(100, progress.progressBps / 100).toFixed(2) + '%';
  }, [progress]);

  return (
    <div className="page-stack">
      <SectionTitle
        kicker="V4 / LIVE WORKSPACE"
        title="Launchpad & Curve Terminal"
        description="Find the tokens you launched, inspect live ALC state, request SDK quotes and trade only when the curve is Active."
        right={<div className="hero-tag"><span className="hero-tag-dot" />GIWA SEPOLIA · TESTNET</div>}
      />

      <div className="workspace-tabs" role="tablist" aria-label="Launchpad workspace">
        <button className={section === 'terminal' ? 'active' : ''} onClick={() => setSection('terminal')} role="tab" aria-selected={section === 'terminal'}>
          <Icon name="activity" size={16} /> Curve Terminal
        </button>
        <button className={section === 'policy' ? 'active' : ''} onClick={() => setSection('policy')} role="tab" aria-selected={section === 'policy'}>
          <Icon name="shield" size={16} /> Config Policy
        </button>
        <button className={section === 'builder' ? 'active' : ''} onClick={() => setSection('builder')} role="tab" aria-selected={section === 'builder'}>
          <Icon name="plus" size={16} /> Config Builder
        </button>
      </div>

      {section === 'policy' ? (
        <LiquidityLab configReview={configReview} onNavigate={onNavigate} />
      ) : section === 'builder' ? (
        <>
          <Panel eyebrow="IMMUTABLE V4 CONFIG" title="Build a New Config">
            <p className="panel-description">Derive a new concentrated-graduation Config from an enabled, reviewed template. The SDK calculates the curve, destination liquidity, migration base reserve, vesting allocation and total supply together. No token is created in this step.</p>
            <div className="config-builder-grid">
              <Field label="Template Config ID" hint="Choose an enabled template after reviewing its complete on-chain policy. Config #6 is blocked.">
                <input value={templateId} onChange={(event) => { setTemplateId(event.target.value.replace(/[^0-9]/g, '')); setConfigPreview(null); }} inputMode="numeric" placeholder="Enter Config ID" />
              </Field>
              <Field label="Sale Allocation" hint="Human-readable token units; SDK converts using template decimals.">
                <input value={saleSupply} onChange={(event) => { setSaleSupply(event.target.value); setConfigPreview(null); }} inputMode="decimal" placeholder="e.g. 700000000" />
              </Field>
              <Field label="Graduation Quote Threshold" hint="Human-readable WETH units.">
                <input value={quoteThreshold} onChange={(event) => { setQuoteThreshold(event.target.value); setConfigPreview(null); }} inputMode="decimal" placeholder="e.g. 10" />
              </Field>
              <Field label="Immutable Config Owner" hint="The connected wallet becomes Config owner.">
                <input value={walletAddress || ''} readOnly placeholder="Connect Wallet" />
              </Field>
            </div>
            <div className="curve-trade-actions">
              {!walletAddress && <Button variant="secondary" onClick={onConnect}>Connect Wallet</Button>}
              <Button onClick={buildConfigPreview} disabled={busy || !templateId || !saleSupply || !quoteThreshold || !walletAddress || walletChainId !== 91342} icon="shield">Validate & Preview Config</Button>
            </div>
            {configPreview && (
              <div className="config-economics">
                <div className="config-economics-heading">
                  <div><span className="eyebrow">SDK-VALIDATED ECONOMICS</span><strong>Graduation Reconciliation</strong></div>
                  <Status tone="success">Preview Passed</Status>
                </div>
                <div className="readout-line"><span>Template Hash</span><strong className="mono">{configPreview.templateHash.slice(0, 14)}…</strong></div>
                <div className="readout-line"><span>Confirmed Block</span><strong className="mono">{configPreview.blockNumber}</strong></div>
                <div className="readout-line"><span>Sale Allocation</span><strong>{formatCurveAmount(configPreview.economics.saleAllocationRaw, configPreview.tokenDecimals)} tokens</strong></div>
                <div className="readout-line"><span>Gross Migration Base</span><strong>{formatCurveAmount(configPreview.economics.grossMigrationBaseRaw, configPreview.tokenDecimals)} tokens</strong></div>
                <div className="readout-line"><span>Gross Migration Quote</span><strong>{formatCurveAmount(configPreview.economics.grossMigrationQuoteRaw, configPreview.quoteDecimals)} {configPreview.quoteSymbol}</strong></div>
                <div className="readout-line"><span>Migration Quote Fee</span><strong>{formatCurveAmount(configPreview.economics.migrationQuoteFeeRaw, configPreview.quoteDecimals)} {configPreview.quoteSymbol}</strong></div>
                <div className="readout-line"><span>Locked Base Vesting</span><strong>{formatCurveAmount(configPreview.economics.lockedBaseRaw, configPreview.tokenDecimals)} tokens</strong></div>
                <div className="readout-line"><span>Quote Surplus to Protocol</span><strong>{formatCurveAmount(configPreview.economics.quoteSurplusToProtocolRaw, configPreview.quoteDecimals)} {configPreview.quoteSymbol}</strong></div>
                <div className="readout-line"><span>Total Token Supply</span><strong>{formatCurveAmount(configPreview.economics.totalSupplyRaw, configPreview.tokenDecimals)} tokens</strong></div>
                <details className="config-json-review">
                  <summary>Review Full Immutable Config & Curve</summary>
                  <pre>{JSON.stringify({ config: configPreview.config, curve: configPreview.curve }, (key, value) => typeof value === 'bigint' ? value.toString() : value, 2)}</pre>
                </details>
                <div className="inline-warning">This preview inherits the template's fee schedule, recipients, vesting and LP policy. Review the full Config above before creating it. Config creation is a separate wallet transaction; it does not create a token.</div>
                <Button onClick={submitConfig} disabled={busy || !walletAddress || walletChainId !== 91342} icon="wallet">Create Config with Wallet</Button>
              </div>
            )}
          </Panel>
          {error && <div className="inline-error" role="alert">{error}</div>}
          {message && <div className="inline-success" role="status">{message}</div>}
        </>
      ) : (
        <>
          <Panel eyebrow="YOUR TOKENS" title="Your Launches" action={<Button variant="secondary" onClick={refreshLaunches} disabled={scanning || !walletAddress} icon="refresh">{scanning ? 'Scanning…' : 'Refresh'}</Button>}>
            <p className="panel-description">Tokens created by your connected wallet in the most recent 100,000 blocks. Launches from other wallets are not listed here.</p>
            {scanBlock && <div className="readout-line"><span>Scanned Through Block</span><strong className="mono">{scanBlock}</strong></div>}
            {scanWarnings.length > 0 && <div className="inline-warning">{scanWarnings.length} block range(s) could not be read. The list may be incomplete; refresh after RPC recovery.</div>}
            {myLaunches.length ? (
              <div className="launch-discovery-list">
                {myLaunches.map((item) => (
                  <button className="launch-discovery-row" key={item.curve} onClick={() => void loadCurve(item.curve)}>
                    <span className="launch-discovery-symbol">{String(item.symbol || '??').slice(0, 3)}</span>
                    <span className="launch-discovery-copy">
                      <strong>{item.name || 'Token'} <small>${item.symbol || 'UNKNOWN'}</small></strong>
                      <span>Config #{String(item.configId)} · {shortAddress(item.curve)}</span>
                    </span>
                    <Icon name="chevron-right" size={17} />
                  </button>
                ))}
              </div>
            ) : !walletAddress ? (
              <EmptyState icon="wallet" title="Connect Your Wallet">
                Connect your wallet to see the tokens you launched.
                <div className="center-action"><Button onClick={onConnect} icon="wallet">Connect Wallet</Button></div>
              </EmptyState>
            ) : (
              <EmptyState icon="activity" title={scanning ? 'Scanning Recent Blocks' : 'No Launches Found for This Wallet'}>
                {scanning ? 'Reading your launches from GIWA Sepolia.' : 'This wallet has not launched a token in the scanned block range. Create one in Token Studio, or paste a curve address below to inspect it.'}
              </EmptyState>
            )}
          </Panel>

          <Panel eyebrow="CURVE INSPECTION" title="Inspect a V4 Curve">
            <div className="curve-address-form">
              <Field label="Curve Contract Address" hint="Paste the curve address from a confirmed LaunchCreated receipt.">
                <input value={curveAddress} onChange={(event) => setCurveAddress(event.target.value.trim())} placeholder="0x…" spellCheck="false" autoCapitalize="off" />
              </Field>
              <Button onClick={() => void loadCurve(curveAddress)} disabled={busy || !curveAddress} icon="search">Inspect Curve</Button>
            </div>
            {error && <div className="inline-error" role="alert">{error}</div>}
            {message && <div className="inline-success" role="status">{message}</div>}
            {snapshot && (
              <>
                <div className="curve-summary-grid">
                  <div className="curve-summary-card"><span>CURVE STATUS</span><strong>{statusLabel[currentStatus] || 'Unknown'}</strong><small>Status {currentStatus}</small></div>
                  <div className="curve-summary-card"><span>GRADUATION PROGRESS</span><strong>{progressLabel}</strong><small>{formatCurveAmount(progress.current, snapshot.quoteDecimals)} / {formatCurveAmount(progress.target, snapshot.quoteDecimals)} {snapshot.quoteSymbol}</small></div>
                  <div className="curve-summary-card"><span>BASE RESERVE</span><strong>{formatCurveAmount(snapshot.state.baseReserve, snapshot.baseDecimals, 4)}</strong><small>{snapshot.baseSymbol}</small></div>
                  <div className="curve-summary-card"><span>QUOTE RESERVE</span><strong>{formatCurveAmount(snapshot.state.quoteReserve, snapshot.quoteDecimals, 4)}</strong><small>{snapshot.quoteSymbol}</small></div>
                </div>
                <div className="curve-detail-list">
                  <div className="readout-line"><span>Curve</span><strong className="mono">{shortAddress(snapshot.curveAddress)}</strong></div>
                  <div className="readout-line"><span>Base Token</span><strong className="mono">{shortAddress(snapshot.state.baseToken)} · {snapshot.baseSymbol}</strong></div>
                  <div className="readout-line"><span>Quote Token</span><strong className="mono">{shortAddress(snapshot.state.quoteToken)} · {snapshot.quoteSymbol}</strong></div>
                  <div className="readout-line"><span>Creator</span><strong className="mono">{shortAddress(snapshot.state.creator)}</strong></div>
                  <div className="readout-line"><span>Config ID</span><strong>{String(snapshot.state.configId)}</strong></div>
                  <div className="readout-line"><span>Snapshot Block</span><strong className="mono">{snapshot.blockNumber}</strong></div>
                  {currentStatus === 3 && <div className="readout-line"><span>Canonical Pool</span><strong className="mono">{shortAddress(snapshot.state.canonicalPool)}</strong></div>}
                </div>
              </>
            )}
          </Panel>

          {snapshot && currentStatus === 1 && (
            <Panel eyebrow="PRE-GRADUATION ALC" title="Buy & Sell">
              <p className="panel-description">Quotes are read at the inspected block. Before signing, the SDK rebuilds the order against fresh state, rejects partial fills, applies 1% slippage protection and requests only the required ERC-20 allowance. Curve buys are paid in WETH: if your wallet holds less WETH than the amount, your wallet is first asked to wrap the missing amount from ETH in a separate transaction.</p>
              <div className="swap-toggle">
                <button className={side === 'buy' ? 'active' : ''} onClick={() => { setSide('buy'); setQuote(null); }}>Buy {snapshot.baseSymbol}</button>
                <button className={side === 'sell' ? 'active' : ''} onClick={() => { setSide('sell'); setQuote(null); }}>Sell {snapshot.baseSymbol}</button>
              </div>
              <Field label={'Amount In (' + (side === 'sell' ? snapshot.baseSymbol : snapshot.quoteSymbol) + ')'}>
                <input inputMode="decimal" value={amount} onChange={(event) => { setAmount(event.target.value); setQuote(null); }} placeholder="0.001" />
              </Field>
              <div className="curve-trade-actions">
                <Button variant="secondary" onClick={requestQuote} disabled={busy || !amount} icon="calculator">Get Quote</Button>
                <Button onClick={submitTrade} disabled={busy || !canTrade || quote?.kind === 'graduation-boundary'} icon="wallet">{busy ? 'Processing…' : 'Trade with Wallet'}</Button>
              </div>
              {quote && (
                <div className="quote-result">
                  <span>SDK {quote.kind === 'graduation-boundary' ? 'Graduation-Boundary Quote' : 'Expected Output'} · Block {quote.blockNumber}</span>
                  <strong>{formatCurveAmount(quote.amountOut, quote.outputDecimals)} {quote.outputSymbol}</strong>
                  <small>Input {formatCurveAmount(quote.amountIn, quote.inputDecimals)} {quote.inputSymbol} · Fee {formatCurveAmount(quote.fee, quote.inputDecimals)} {quote.inputSymbol}{quote.amountLeft > 0n ? ' · Unused Input ' + formatCurveAmount(quote.amountLeft, quote.inputDecimals) + ' ' + quote.inputSymbol : ''}</small>
                </div>
              )}
              {quote?.kind === 'graduation-boundary' && (
                <div className="final-fill-panel">
                  <div className="inline-warning">This buy reaches the Graduation boundary. The input amount is a maximum; the contract may consume less and refund the unused quote asset. Final fill and migration are separate transactions.</div>
                  <Button block onClick={submitFinalFill} disabled={busy || !canTrade || side !== 'buy'}>Execute Final Fill & Verify Refund</Button>
                </div>
              )}
              {busy && <div className="inline-success" role="status">Working… Your wallet may open one or more prompts (wrap, approval, swap). This can take up to 30 seconds. Keep this tab open.</div>}
              {!walletAddress && <Button block variant="secondary" onClick={onConnect}>Connect Wallet to Trade</Button>}
              {walletAddress && walletChainId !== 91342 && <div className="inline-warning">Switch your wallet to GIWA Sepolia (91342) before trading.</div>}
            </Panel>
          )}

          {snapshot && currentStatus === 2 && (
            <Panel eyebrow="GRADUATION" title="Ready to Migrate">
              <div className="inline-warning">The curve reports ReadyToMigrate. Migration is a separate transaction; this action does not execute another buy or final fill.</div>
              <Button onClick={migrate} disabled={busy || !walletAddress || walletChainId !== 91342}>{busy ? 'Preparing Migration…' : 'Review Migration in Wallet'}</Button>
              {!walletAddress && <Button variant="secondary" onClick={onConnect}>Connect Wallet</Button>}
            </Panel>
          )}

          {snapshot && currentStatus === 3 && (
            <>
              <Panel eyebrow="POST-GRADUATION ARL" title="Canonical Pool Trading">
                <Status tone="success">Migration State Confirmed</Status>
                <p className="panel-description">The canonical pool is read from the confirmed V4 curve state. The SDK prepares direct-wallet concentrated-pool swaps with fresh quotes, exact approvals, simulation and receipt-block output reconciliation. A buy that needs more WETH than your wallet holds first asks your wallet to wrap the missing amount from ETH.</p>
                <div className="readout-line"><span>Canonical Pool</span><strong className="mono">{shortAddress(snapshot.state.canonicalPool)}</strong></div>
                <div className="swap-toggle">
                  <button className={poolSide === 'buy' ? 'active' : ''} onClick={() => { setPoolSide('buy'); setPoolQuote(null); }}>Buy {snapshot.baseSymbol}</button>
                  <button className={poolSide === 'sell' ? 'active' : ''} onClick={() => { setPoolSide('sell'); setPoolQuote(null); }}>Sell {snapshot.baseSymbol}</button>
                </div>
                <Field label={'Amount In (' + (poolSide === 'sell' ? snapshot.baseSymbol : snapshot.quoteSymbol) + ')'}>
                  <input inputMode="decimal" value={poolAmount} onChange={(event) => { setPoolAmount(event.target.value); setPoolQuote(null); }} placeholder="0.001" />
                </Field>
                <div className="curve-trade-actions">
                  <Button variant="secondary" onClick={requestPoolQuote} disabled={busy || !walletAddress}>Get ARL Quote</Button>
                  <Button onClick={submitPoolTrade} disabled={busy || !walletAddress || walletChainId !== 91342}>Swap on ARL Pool</Button>
                </div>
                {poolQuote && <div className="quote-result">
                  <span>SDK Quote · Block {poolQuote.quoteBlockNumber}</span>
                  <strong>{formatCurveAmount(poolQuote.expectedAmountOut, poolQuote.outputDecimals)} {poolQuote.outputSymbol}</strong>
                  <small>Minimum {formatCurveAmount(poolQuote.minimumAmountOut, poolQuote.outputDecimals)} {poolQuote.outputSymbol} · Approval Transactions: {poolQuote.approvalCount}</small>
                </div>}
              </Panel>
              <Panel eyebrow="ARL POSITION MANAGEMENT" title="Claim LP Position Fees">
                <p className="panel-description">Enter the concentrated position manager's NFT token ID, not a pool-local position number. The SDK verifies the pool and caller's claim authority before signing. Fees are paid to the NFT owner.</p>
                <Field label="ARL Pool Address">
                  <input value={lpPoolAddress || snapshot.state.canonicalPool} onChange={(event) => setLpPoolAddress(event.target.value.trim())} placeholder="0x…" spellCheck="false" autoCapitalize="off" />
                </Field>
                <Field label="Position Manager NFT Token ID">
                  <input value={lpTokenId} onChange={(event) => setLpTokenId(event.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" placeholder="Enter NFT token ID" />
                </Field>
                <Button onClick={submitLpClaim} disabled={busy || !walletAddress || walletChainId !== 91342 || !lpTokenId || !(lpPoolAddress || snapshot?.state?.canonicalPool)}>Claim Position Fees</Button>
              </Panel>
            </>
          )}
          {walletAddress && (
            <Panel eyebrow="CREATOR & PARTNER REVENUE" title="FeeVault Claims">
              <p className="panel-description">FeeVault claimable balances are aggregated by fee token and beneficiary, not by individual launch. Creator or Partner rights are checked by the protocol when the claim is simulated.</p>
              <Field label="Fee Token Address">
                <input value={feeTokenAddress} onChange={(event) => { setFeeTokenAddress(event.target.value.trim()); setFeeClaimable(null); }} placeholder="0x…" spellCheck="false" autoCapitalize="off" />
              </Field>
              <div className="curve-trade-actions">
                <Button variant="secondary" onClick={checkFeeClaimable} disabled={busy || walletChainId !== 91342}>Check Claimable Fees</Button>
                <Button onClick={submitFeeClaim} disabled={busy || walletChainId !== 91342 || !feeClaimable || feeClaimable.claimable <= 0n}>Claim to My Wallet</Button>
              </div>
              {feeClaimable && <div className="quote-result">
                <span>FeeVault · Confirmed Block {feeClaimable.blockNumber}</span>
                <strong>{formatCurveAmount(feeClaimable.claimable, feeClaimable.decimals)} {feeClaimable.symbol}</strong>
                <small>Fee Token {shortAddress(feeTokenAddress)} · Beneficiary {shortAddress(walletAddress)}</small>
              </div>}
            </Panel>
          )}
        </>
      )}
    </div>
  );
}
