import React from 'react';
import { Panel, SectionTitle, StatCard, Status, Button, EmptyState } from '../components/Primitives.jsx';
import Icon from '../components/Icons.jsx';
import { CHAIN_ID } from '../lib/ammora.js';
import { shortAddress } from '../lib/wallet.js';

function timeLabel(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function Dashboard({
  walletAddress, walletChainId, drafts, activities, configReview, onNavigate,
  deploymentStatus, onVerifyDeployment, verificationBusy,
}) {
  const confirmed = activities.filter((item) => item.status === 'confirmed').length;
  const latest = activities.slice(0, 4);
  const verified = deploymentStatus?.status === 'verified';

  return (
    <div className="page-stack">
      <SectionTitle
        kicker="BLUEPRINT / V4 WORKSPACE / 01"
        title="A Clearer Path from Config to Launch"
        description="Inspect immutable launch settings, verify the GIWA deployment and review each transaction before approving it in your wallet."
        right={<div className="hero-tag"><span className="hero-tag-dot" />TESTNET ENVIRONMENT</div>}
      />

      <section className="welcome-banner">
        <div className="welcome-copy">
          <div className="welcome-overline">GIWA SEPOLIA · AMMORA SDK 0.3.9</div>
          <h2>From Config<br /><em>to Launch.</em></h2>
          <p>Inspect the on-chain policy, verify the deployment, simulate the SDK-built transaction and approve it only after reviewing the details.</p>
          <div className="welcome-actions">
            <Button onClick={() => onNavigate('token')} icon="arrow">Open Token Studio</Button>
            <a className="button button-secondary" href="https://docs.ammora.org/guides/launchpad" target="_blank" rel="noreferrer">
              <Icon name="external" size={15} /> SDK Launch Guide
            </a>
          </div>
        </div>
        <div className="blueprint-art" aria-hidden="true">
          <div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="orbit orbit-three" />
          <div className="blueprint-core"><span className="core-top">BLUEPRINT</span><strong>BP</strong><span className="core-bottom">V4 / {CHAIN_ID}</span></div>
          <span className="art-node node-a" /><span className="art-node node-b" /><span className="art-node node-c" />
          <span className="art-label art-label-a">CONFIG / V4</span><span className="art-label art-label-b">EXECUTION LAYER</span>
        </div>
      </section>

      <div className="stat-grid">
        <StatCard label="Saved Drafts" value={drafts.length} detail="Stored in This Browser" icon="vault" tone="blue" />
        <StatCard label="Connected Wallet" value={walletAddress ? shortAddress(walletAddress) : 'Not Connected'} detail={walletAddress ? 'Wallet Account Detected' : 'Connect Your Wallet to Continue'} icon="wallet" tone="cyan" />
        <StatCard label="Launch Transactions" value={activities.length} detail={confirmed + ' Confirmed'} icon="activity" tone="green" />
        <StatCard label="Selected Config" value={configReview ? '#' + configReview.configId : '—'} detail={configReview ? 'Inspected at Block ' + configReview.blockNumber : 'No On-Chain Config Inspected'} icon="shield" tone="amber" />
      </div>

      <section className="protocol-ribbon" aria-label="Protocol and deployment profile">
        <div className="protocol-fact">
          <span>SDK VERSION</span><strong>0.3.9</strong><small>Exact Dependency Pin</small>
        </div>
        <div className="protocol-fact">
          <span>NETWORK</span><strong>GIWA Sepolia</strong><small>Chain ID {CHAIN_ID}</small>
        </div>
        <div className="protocol-fact">
          <span>DEPLOYMENT</span><strong>Auto-Route V4</strong><small>Deployment Selected by the SDK</small>
        </div>
        <div className="protocol-fact">
          <span>APPROVAL</span><strong>Wallet-Controlled</strong><small>You Approve Every Transaction</small>
        </div>
      </section>

      <section className="execution-path" aria-label="Supported launch workflow">
        <div className="execution-path-heading">
          <div><span className="eyebrow">SUPPORTED WORKFLOW</span><h2>From Inspection to Confirmed Receipt</h2></div>
          <span className="execution-path-caption">CURRENT RELEASE</span>
        </div>
        <div className="execution-steps">
          <article className="execution-step is-live">
            <span className="execution-number">01</span>
            <div><strong>Inspect the Config</strong><small>Registry, V4 Core and Deployment Checks</small></div>
            <span className="execution-state">LIVE</span>
          </article>
          <article className="execution-step is-live">
            <span className="execution-number">02</span>
            <div><strong>Build and Simulate</strong><small>Transaction Data Built at a Confirmed Block</small></div>
            <span className="execution-state">LIVE</span>
          </article>
          <article className="execution-step is-live">
            <span className="execution-number">03</span>
            <div><strong>Approve and Verify</strong><small>Wallet Signature and Canonical Receipt</small></div>
            <span className="execution-state">LIVE</span>
          </article>
          <article className="execution-step is-limited">
            <span className="execution-number">04</span>
            <div><strong>Trading &amp; Post-Launch Tools</strong><small>State-Gated ALC/ARL Swaps, Final Fill, Migration and Fee Claims</small></div>
            <span className="execution-state">SCOPED</span>
          </article>
        </div>
      </section>

      <div className="dashboard-grid">
        <Panel className="quick-panel" eyebrow="WORKFLOW" title="Your Workspace">
          <div className="workflow-list">
            <button className="workflow-row" onClick={() => onNavigate('token')}>
              <span className="workflow-icon"><Icon name="token" /></span>
              <span className="workflow-text"><strong>Token Studio</strong><small>Configure token identity and inspect a V4 launch Config.</small></span>
              <Icon name="arrow" size={17} />
            </button>
            <button className="workflow-row" onClick={() => onNavigate('liquidity')}>
              <span className="workflow-icon"><Icon name="liquidity" /></span>
              <span className="workflow-text"><strong>Launchpad &amp; Config Policy</strong><small>Use the curve terminal, review a Config's migration model, quote asset and liquidity rules, or build a new Config.</small></span>
              <Icon name="arrow" size={17} />
            </button>
            <button className="workflow-row" onClick={() => onNavigate('vault')}>
              <span className="workflow-icon"><Icon name="vault" /></span>
              <span className="workflow-text"><strong>Draft Library</strong><small>Organize saved drafts separately from on-chain Configs.</small></span>
              <Icon name="arrow" size={17} />
            </button>
          </div>
        </Panel>

        <Panel className="network-panel" eyebrow="CONNECTION" title="Network &amp; Wallet">
          <div className="network-readout">
            <div className="network-emblem"><span /></div>
            <div><strong>GIWA Sepolia</strong><small>Ammora V4 Deployment Selected by the SDK</small></div>
            <Status tone={verified ? 'success' : deploymentStatus?.status === 'error' ? 'warning' : 'neutral'}>
              {verified ? 'Runtime Verified' : deploymentStatus?.status === 'error' ? 'Check Incomplete' : 'Not Verified'}
            </Status>
          </div>
          <div className="readout-line"><span>Chain ID</span><strong className="mono">{CHAIN_ID}</strong></div>
          <div className="readout-line"><span>Wallet</span><strong className="mono">{walletAddress ? shortAddress(walletAddress) : 'Not Connected'}</strong></div>
          <div className="readout-line"><span>Wallet Network</span><strong>{walletChainId ? (walletChainId === CHAIN_ID ? 'GIWA Sepolia' : 'Chain ' + walletChainId) : 'Unknown'}</strong></div>
          <div className="readout-line"><span>Runtime Contracts</span><strong>{verified ? deploymentStatus.runtimeContractsVerified + ' Verified' : 'Not Checked'}</strong></div>
          <div className="readout-line"><span>Explorer Source Checks</span><strong>{verified ? deploymentStatus.explorer.length + ' Addresses Verified' : 'Not Checked'}</strong></div>
          {deploymentStatus?.status === 'error' && <div className="inline-warning">{deploymentStatus.message}</div>}
          {verified && <div className="verification-foot">Verified at confirmed block <span className="mono">{deploymentStatus.blockNumber}</span> · slot <span className="mono">{deploymentStatus.slot}</span></div>}
          <Button block variant="secondary" onClick={onVerifyDeployment} disabled={verificationBusy} icon="shield">
            {verificationBusy ? 'Verifying Deployment…' : verified ? 'Run Verification Again' : 'Verify Deployment'}
          </Button>
        </Panel>
      </div>

      <Panel eyebrow="RELEASE SCOPE / CLEAR BY DESIGN" title="What This Release Does — and Does Not Do">
        <div className="scope-release-grid">
          <div>
            <Status tone="success">Implemented</Status>
            <ul>
              <li>GIWA Sepolia identity checks and confirmed-block V4 Config inspection</li>
              <li>SDK Config Builder plus separate token and pre-graduation curve creation</li>
              <li>Active-curve ALC quotes/swaps and graduation-boundary final fill</li>
              <li>ReadyToMigrate transaction flow with receipt and canonical-pool verification</li>
              <li>Post-migration concentrated ARL swaps planned by the SDK pool client</li>
              <li>Creator/Partner FeeVault claims and manual NFT-based LP fee claims</li>
            </ul>
          </div>
          <div>
            <Status tone="warning">Not in This Release</Status>
            <ul>
              <li>Atomic Config + token + first-buy creation</li>
              <li>Compounding or unknown migration modes</li>
              <li>LP position creation, add/remove/rebalance and vesting administration</li>
              <li>AFS fee-split vault administration and automatic wallet NFT discovery</li>
              <li>Aggregation-router/native-route execution and network-wide analytics</li>
            </ul>
          </div>
        </div>
        <div className="integrity-note"><Icon name="shield" size={16} /><span>“Auto-route” is the SDK deployment-profile name, not an aggregation-router executor. Token creation uses the V4 Launch Factory; curve swaps, final fill, migration, ARL swaps and fee claims are separate direct-wallet actions. Aggregation-router and native-route execution are not implemented. Read the <a href="https://docs.ammora.org/guides/launchpad" target="_blank" rel="noreferrer">official launchpad lifecycle guide</a> for the full protocol lifecycle.</span></div>
      </Panel>

      <Panel eyebrow="FOR REVIEWERS & BUILDERS" title="Technical References" action={<Status tone="success">Public Source</Status>}>
        <div className="resource-grid">
          <a className="resource-card" href="https://docs.ammora.org/guides/launchpad" target="_blank" rel="noreferrer">
            <span className="resource-icon"><Icon name="book" size={18} /></span>
            <span className="resource-copy"><strong>Official Launchpad Guide</strong><small>SDK Workflow, Config Policy and Lifecycle Boundaries</small></span>
            <Icon name="external" size={15} />
          </a>
          <a className="resource-card" href="https://github.com/AmmoraLabs/ammora-examples" target="_blank" rel="noreferrer">
            <span className="resource-icon"><Icon name="code" size={18} /></span>
            <span className="resource-copy"><strong>Official SDK Examples</strong><small>Reference Implementations for SDK 0.3.9</small></span>
            <Icon name="external" size={15} />
          </a>
          <a className="resource-card" href="https://github.com/Dracarysearth/BLUEPRINT" target="_blank" rel="noreferrer">
            <span className="resource-icon"><Icon name="github" size={18} /></span>
            <span className="resource-copy"><strong>Project Source Code</strong><small>Independent Build · Vite · React · viem</small></span>
            <Icon name="external" size={15} />
          </a>
        </div>
        <div className="integrity-note"><Icon name="shield" size={16} /><span>This is an independent community build, not an official Ammora product. Token launch and post-launch tools are separate, state-gated wallet operations; the app does not imply that every curve, pool or account is eligible.</span></div>
      </Panel>

      <Panel eyebrow="RECENT ACTIVITY" title="Latest Launch Activity" action={<Button variant="ghost" onClick={() => onNavigate('activity')}>View Activity <Icon name="arrow" size={14} /></Button>}>
        {latest.length ? (
          <div className="activity-list">
            {latest.map((item) => (
              <div className="activity-row" key={item.id}>
                <span className="activity-icon"><Icon name="token" size={16} /></span>
                <div className="activity-main">
                  <strong>{item.tokenName || 'Token Launch'} <small>{item.tokenSymbol ? '(' + item.tokenSymbol + ')' : ''}</small></strong>
                  <span className="mono">{item.txHash ? shortAddress(item.txHash) : 'No Transaction Hash'}</span>
                </div>
                <span className="activity-time">{timeLabel(item.createdAt)}</span>
                <Status tone={item.status === 'confirmed' ? 'success' : item.status === 'failed' ? 'danger' : 'warning'}>
                  {item.status === 'confirmed' ? 'Confirmed' : item.status === 'failed' ? 'Reverted' : item.status === 'confirmed_unreconciled' ? 'Receipt Needs Review' : 'Pending'}
                </Status>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState icon="activity" title="No Launch Activity Yet">
            Only transactions submitted by this browser are recorded here. On-chain history is not indexed globally.
          </EmptyState>
        )}
      </Panel>

      <div className="integrity-note"><Icon name="shield" size={17} /><span><strong>Safety boundary</strong> — previews and local drafts are not deployments. A launch is marked reconciled only after a successful receipt and the SDK LaunchCreated event match the reviewed Config identity.</span></div>
    </div>
  );
}
