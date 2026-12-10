import React, { useState } from 'react';
import { Panel, SectionTitle, Field, Button, Status } from '../components/Primitives.jsx';
import Icon from '../components/Icons.jsx';
import { readConfigBatch, startConfigScan } from '../lib/configs.js';
import { isValidTokenSymbol, validateMetadataUri } from '../lib/validation.js';

function raw(value) {
  if (value === null || value === undefined) return 'Not Exposed';
  return typeof value === 'bigint' ? value.toString() : String(value);
}

function safeJson(value) {
  return JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? item.toString() : item, 2);
}

export default function TokenStudio({
  form, setForm, configReview, onInspectConfig, onSaveDraft, onPreview,
  onInvalidatePreview, onInvalidateConfigReview, busy, error, notice,
}) {
  const [scan, setScan] = useState(null);
  const [foundConfigs, setFoundConfigs] = useState([]);
  const [finding, setFinding] = useState(false);
  const [finderError, setFinderError] = useState('');
  const [templateCopied, setTemplateCopied] = useState(false);

  const update = (key, value) => {
    onInvalidatePreview?.();
    if (key === 'configId' && String(value) !== String(configReview?.configId ?? '')) {
      onInvalidateConfigReview?.();
    }
    setForm((current) => ({ ...current, [key]: value }));
  };

  // Reads the next few Configs from the V4 Registry, newest first, so people can pick one that is launchable.
  const findConfigs = async () => {
    setFinding(true);
    setFinderError('');
    try {
      const state = scan || await startConfigScan();
      const result = await readConfigBatch(state, (item) => {
        setFoundConfigs((current) => current.some((entry) => entry.configId === item.configId) ? current : [...current, item]);
      });
      setScan({ blockNumber: state.blockNumber, cursor: result.cursor });
    } catch (cause) {
      setFinderError(cause?.shortMessage || cause?.message || 'Configs could not be read from the registry.');
    } finally {
      setFinding(false);
    }
  };

  const config = configReview?.entry?.config;
  const identity = configReview?.entry?.identity || {};
  const liquidity = config?.liquidityDistribution || {};
  const matched = Boolean(configReview && String(configReview.configId) === String(form.configId));
  const usable = Boolean(matched && configReview.entry.enabled && Number(form.decimals) === Number(config.tokenDecimals));
  const scanDone = Boolean(scan && scan.cursor === '0');

  // Required token details, checked as the person types.
  const nameOk = form.name.trim().length >= 2;
  const symbolOk = isValidTokenSymbol(form.symbol);
  let metadataError = '';
  if (form.metadataURI.trim()) {
    try { validateMetadataUri(form.metadataURI); } catch (cause) { metadataError = cause.message; }
  }
  const metadataOk = Boolean(form.metadataURI.trim()) && !metadataError;
  const detailsDone = nameOk && symbolOk && metadataOk;

  const missing = [];
  if (!nameOk) missing.push('Enter a token name (at least 2 characters).');
  if (!symbolOk) missing.push('Enter a symbol with 2–12 letters or numbers.');
  if (!metadataOk) missing.push('Add a valid metadata link (HTTPS, IPFS or Arweave).');
  if (!usable) missing.push(matched ? 'The inspected Config must be enabled and match the token decimals.' : 'Find a Config and press Inspect Config.');

  const metadataTemplate = JSON.stringify({
    name: form.name.trim() || 'Your Token Name',
    symbol: form.symbol.trim() || 'SYMBOL',
    description: form.description.trim() || 'A short description of your token.',
    image: 'https://your-host.example/logo.png',
  }, null, 2);

  const copyTemplate = async () => {
    try {
      await navigator.clipboard.writeText(metadataTemplate);
      setTemplateCopied(true);
      window.setTimeout(() => setTemplateCopied(false), 2500);
    } catch {
      setTemplateCopied(false);
    }
  };

  return (
    <div className="page-stack">
      <SectionTitle kicker="TOKEN SETUP / 02" title="Token Studio" description="Describe your token, choose a launchable Config and review the launch before your wallet opens." right={<Status tone={usable && detailsDone ? 'success' : 'neutral'}>{usable && detailsDone ? 'Ready to Review' : 'Setup in Progress'}</Status>} />

      <ol className="studio-steps" aria-label="Launch steps">
        <li className={'studio-step ' + (detailsDone ? 'is-done' : 'is-current')}>
          <span className="studio-step-number">{detailsDone ? <Icon name="check" size={14} /> : '1'}</span>
          <div><strong>Describe Your Token</strong><small>Name, symbol and metadata link</small></div>
        </li>
        <li className={'studio-step ' + (usable ? 'is-done' : detailsDone ? 'is-current' : '')}>
          <span className="studio-step-number">{usable ? <Icon name="check" size={14} /> : '2'}</span>
          <div><strong>Choose a Config</strong><small>Find a launchable Config and inspect it</small></div>
        </li>
        <li className={'studio-step ' + (usable && detailsDone ? 'is-current' : '')}>
          <span className="studio-step-number">3</span>
          <div><strong>Review and Launch</strong><small>Simulate, then confirm in your wallet</small></div>
        </li>
      </ol>

      {/* Each row holds two cards of equal width and equal height. */}
      <div className="studio-grid token-studio-grid">
        <Panel className="token-studio-info-panel" eyebrow="STEP 1" title="Describe Your Token">
          <div className="form-grid token-studio-form-grid">
            <Field className="token-studio-field" label="Token Name">
              <input value={form.name} onChange={(event) => update('name', event.target.value)} placeholder="e.g. Blue Current" maxLength={64} autoComplete="off" />
            </Field>
            <Field className="token-studio-field" label="Token Symbol" hint="2–12 letters or numbers">
              <input value={form.symbol} onChange={(event) => update('symbol', event.target.value.toUpperCase())} placeholder="e.g. BLUE" maxLength={12} autoComplete="off" />
            </Field>
            <Field label="Metadata Link" className="token-studio-field token-studio-field--full field-full" hint="A link to the JSON file that describes your token (HTTPS, IPFS or Arweave).">
              <input value={form.metadataURI} onChange={(event) => update('metadataURI', event.target.value)} placeholder="ipfs://… or https://…" autoComplete="off" spellCheck="false" />
            </Field>
            {metadataError && <div className="field-feedback token-studio-field--full field-full" role="alert">{metadataError}</div>}
            <Field className="token-studio-field" label="Token Decimals" hint={config ? 'Set by the selected Config.' : 'Filled in when you inspect a Config.'}>
              <input value={form.decimals} readOnly aria-readonly="true" />
            </Field>
          </div>

          <details className="studio-help">
            <summary>What is a metadata link? <Icon name="chevron" size={15} /></summary>
            <p>The launch stores a link to a small JSON file that describes your token. Upload a file like the example below (for example to IPFS), then paste its link above. Check the official launchpad guide for any extra fields you need.</p>
            <pre>{metadataTemplate}</pre>
            <Button variant="secondary" onClick={copyTemplate} icon="copy">{templateCopied ? 'Copied' : 'Copy Example'}</Button>
          </details>

          <details className="studio-help">
            <summary>Optional notes (saved only in this browser) <Icon name="chevron" size={15} /></summary>
            <div className="form-grid token-studio-form-grid">
              <Field label="Project Description" className="token-studio-field token-studio-field--full field-full" hint="Shown in the preview. Put the final description in your metadata file.">
                <textarea value={form.description} onChange={(event) => update('description', event.target.value)} placeholder="What is this token for?" rows={3} maxLength={500} />
              </Field>
              <Field className="token-studio-field" label="Supply Note" hint="Not sent on-chain. The Config decides the supply.">
                <input value={form.totalSupply} onChange={(event) => update('totalSupply', event.target.value)} inputMode="decimal" placeholder="1000000000" />
              </Field>
            </div>
          </details>
        </Panel>

        <Panel className="token-card-panel token-studio-preview-panel" eyebrow="LIVE PREVIEW" title="Token Preview">
          <div className="token-preview-card">
            <div className="token-preview-top"><span className="token-chip">TOKEN / V4</span><span className="preview-glow" /></div>
            <div className="token-monogram">{(form.symbol || 'AB').slice(0, 2).toUpperCase()}</div>
            <h3>{form.name || 'Your Token Name'}</h3>
            <div className="token-symbol">{form.symbol ? '$' + form.symbol : '$SYMBOL'}</div>
            <p>{form.description || 'Your project description will appear here.'}</p>
            <div className="token-preview-meta"><span>SUPPLY NOTE</span><strong>{form.totalSupply || 'Not Set'}</strong></div>
            <div className="token-preview-meta"><span>DECIMALS</span><strong>{form.decimals}</strong></div>
          </div>
        </Panel>

        <Panel eyebrow="STEP 2" title="Choose a Config">
          <p className="config-finder-note">A Config sets the token's supply, fees and graduation rules. Press the button to see which recent Configs this launch path accepts, then pick one.</p>
          <div className="config-finder">
            {!scanDone && (
              <Button variant="secondary" onClick={findConfigs} disabled={finding} icon="search">
                {finding ? 'Reading Configs…' : scan ? 'Scan Older Configs' : 'Find Launchable Configs'}
              </Button>
            )}
            {finderError && <div className="inline-error" role="alert"><Icon name="shield" size={16} />{finderError}</div>}
            {foundConfigs.length > 0 && (
              <div className="config-finder-list">
                {foundConfigs.map((item) => (
                  <div className="config-finder-row" key={item.configId}>
                    <div>
                      <strong>Config #{item.configId}</strong>
                      <small>{item.usable ? 'Concentrated · WETH · ' + item.tokenDecimals + ' decimals' : item.reasons.join(' · ')}</small>
                    </div>
                    <Status tone={item.usable ? 'success' : 'neutral'}>{item.usable ? 'Launchable' : 'Not Usable'}</Status>
                    {item.usable && <Button variant="secondary" onClick={() => update('configId', item.configId)}>Use Config</Button>}
                  </div>
                ))}
              </div>
            )}
            {scanDone && <p className="config-finder-note">All Configs in the registry have been read.</p>}
          </div>

          <div className="config-select-row">
            <Field label="Config ID" hint="Pick one above, or type an ID you already know.">
              <input value={form.configId} onChange={(event) => update('configId', event.target.value.replace(/[^\d]/g, ''))} inputMode="numeric" placeholder="e.g. 12" autoComplete="off" />
            </Field>
            <Button onClick={onInspectConfig} disabled={busy || !form.configId} icon="shield">{busy ? 'Inspecting…' : 'Inspect Config'}</Button>
          </div>

          {error && <div className="inline-error" role="alert"><Icon name="shield" size={16} />{error}</div>}
          {notice && <div className="inline-success" role="status"><Icon name="check" size={16} />{notice}</div>}
          {matched && (
            <div className="config-inspection">
              <div className="config-inspection-top">
                <div><span className="eyebrow">INSPECTED CONFIG</span><strong>Config #{configReview.configId}</strong></div>
                <Status tone={configReview.entry.enabled ? 'success' : 'warning'}>{configReview.entry.enabled ? 'Enabled' : 'Disabled'}</Status>
              </div>
              <div className="inspection-grid">
                <div><small>Config Hash</small><span className="mono hash-wrap">{String(configReview.entry.configHash)}</span></div>
                <div><small>Token Decimals</small><strong>{config.tokenDecimals}</strong></div>
                <div><small>Pool Creation Fee</small><span className="mono">{String(config.poolCreationFee)} wei</span></div>
                <div><small>Confirmed Snapshot</small><span className="mono">Block {configReview.blockNumber}</span></div>
              </div>
              <div className="inspection-foot"><Icon name="shield" size={15} />V4 core, runtime bytecode and Factory implementation identities were checked against the SDK's 12-confirmation snapshot. Explorer source verification was checked separately for those addresses. The documented WETH quote-asset and zero base-threshold checks also passed. These checks do not certify the full ALC-to-ARL lifecycle or fee-claim flows.</div>
            </div>
          )}
          {Number(form.configId) === 6 && <div className="inline-error" role="alert"><Icon name="shield" size={16} />Config #6 is affected and blocked for new launches on this GIWA registry.</div>}
        </Panel>

        <Panel eyebrow="WHAT HAPPENS NEXT" title="What This Launch Uses">
          <div className="scope-list">
            <div><Icon name="check" /><span>Launch builder: <b>buildCreateAmmoraV4Launch</b></span></div>
            <div><Icon name="check" /><span>Selected SDK deployment: <b>GIWA auto-route V4</b></span></div>
            <div><Icon name="check" /><span>Creator address: <b>connected wallet</b></span></div>
            <div className="scope-muted"><Icon name="clock" /><span>The selected Config defines the on-chain supply and launch economics. Nothing is sent to your wallet until you review and simulate the transaction.</span></div>
          </div>
        </Panel>

        {matched && (
          <Panel className="studio-grid-full" eyebrow="CONFIG DETAILS" title="Full Config Review">
            <div className="policy-readout-grid">
              <div><small>Quote Token</small><strong className="mono">{raw(config.quoteToken)}</strong></div>
              <div><small>Config Owner</small><strong className="mono">{raw(identity.owner)}</strong></div>
              <div><small>Fee Claimer</small><strong className="mono">{raw(identity.feeClaimer)}</strong></div>
              <div><small>Immutable Total Supply</small><strong className="mono">{raw(config.totalSupply)}</strong></div>
              <div><small>Migration Model</small><strong>{Number(config.migrationMode) === 0 ? 'Concentrated (0)' : 'Unsupported by This Workspace'}</strong></div>
              <div><small>Token Decimals</small><strong>{raw(config.tokenDecimals)}</strong></div>
              <div><small>Migration Quote Threshold</small><strong className="mono">{raw(config.migrationQuoteThreshold)}</strong></div>
              <div><small>Migration Base Threshold</small><strong className="mono">{raw(config.migrationBaseThreshold)}</strong></div>
              <div><small>Cliff Fee</small><strong>{raw(config.cliffFeeBps)} bps</strong></div>
              <div><small>Creator Share (Non-Protocol)</small><strong>{raw(config.creatorShareOfNonProtocolBps)} bps</strong></div>
              <div><small>Migration Quote Fee</small><strong>{raw(config.migrationQuoteFeeBps)} bps</strong></div>
              <div><small>Post-Migration Fee</small><strong>{raw(config.postMigrationFeeBps)} bps</strong></div>
              <div><small>Partner Recipient</small><strong className="mono">{raw(config.partnerRecipient)}</strong></div>
              <div><small>Liquidity Partner</small><strong className="mono">{raw(liquidity.partner)}</strong></div>
              <div><small>Leftover Receiver</small><strong className="mono">{raw(config.leftoverReceiver)}</strong></div>
              <div><small>Partner Permanently Locked</small><strong>{raw(liquidity.partnerPermanentLockedBps)} bps</strong></div>
              <div><small>Creator Permanently Locked</small><strong>{raw(liquidity.creatorPermanentLockedBps)} bps</strong></div>
              <div><small>Partner Unlocked at Graduation</small><strong>{raw(liquidity.partnerUnlockedBps)} bps</strong></div>
              <div><small>Partner Vesting Allocation</small><strong>{raw(liquidity.partnerVesting?.allocationBps)} bps</strong></div>
              <div><small>Creator Vesting Allocation</small><strong>{raw(liquidity.creatorVesting?.allocationBps)} bps</strong></div>
              <div><small>Locked Base Vesting</small><strong className="mono">{raw(config.lockedBaseVesting?.cliffUnlockAmount)} Raw Units at the Cliff</strong></div>
              <div><small>Curve Segments</small><strong>{configReview.entry.segments?.length ?? 0}</strong></div>
              <div><small>Supported Pre-Launch Checks</small><strong>WETH · Base Threshold = 0 · Concentrated Mode</strong></div>
            </div>
            <details className="raw-details">
              <summary>View Full SDK Config and Curve Segments <Icon name="chevron" size={15} /></summary>
              <pre>{safeJson({ config, segments: configReview.entry.segments ?? [], identity })}</pre>
            </details>
            <div className="inline-warning">
              An enabled Config and a successful read do not guarantee that a launch can graduate successfully. Before signing, independently review the quote asset, sale and total supply, migration reserves, fee recipients, liquidity allocation, locks and vesting against the official SDK guide. This application does not calculate or certify those economics.
            </div>
          </Panel>
        )}

        <div className="studio-grid-full studio-actions">
          {missing.length > 0 && (
            <div className="inline-warning" role="status">
              <strong>Still needed before you can review the launch:</strong>
              {missing.map((item) => <div key={item}>• {item}</div>)}
            </div>
          )}
          <div className="form-actions">
            <Button variant="secondary" onClick={onSaveDraft} icon="vault">Save Draft</Button>
            <Button onClick={onPreview} disabled={missing.length > 0 || busy} icon="arrow">Review Launch</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
