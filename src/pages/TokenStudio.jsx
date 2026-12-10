import React, { useEffect, useRef, useState } from 'react';
import { Panel, SectionTitle, Field, Button, Status } from '../components/Primitives.jsx';
import Icon from '../components/Icons.jsx';
import { readConfigBatch, startConfigScan } from '../lib/configs.js';
import { buildMetadataUri, normalizeImageUrl } from '../lib/metadata.js';
import { isValidTokenSymbol } from '../lib/validation.js';

function raw(value) {
  if (value === null || value === undefined) return 'Not Exposed';
  return typeof value === 'bigint' ? value.toString() : String(value);
}

function safeJson(value) {
  return JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? item.toString() : item, 2);
}

export default function TokenStudio({
  form, setForm, configReview, walletAddress, onConnect, onInspectConfig, onSaveDraft, onPreview,
  onInvalidatePreview, onInvalidateConfigReview, busy, error, notice,
}) {
  const [scan, setScan] = useState(null);
  const [foundConfigs, setFoundConfigs] = useState([]);
  const [finding, setFinding] = useState(false);
  const [finderError, setFinderError] = useState('');
  const [customMetadata, setCustomMetadata] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const autoStarted = useRef(false);

  const update = (key, value) => {
    onInvalidatePreview?.();
    if (key === 'configId' && String(value) !== String(configReview?.configId ?? '')) {
      onInvalidateConfigReview?.();
    }
    setForm((current) => ({ ...current, [key]: value }));
  };

  // Selecting a Config also inspects it, so the person never has to press a second button.
  const pickConfig = (configId) => {
    update('configId', configId);
    void onInspectConfig(configId);
  };

  const collect = (item) => {
    setFoundConfigs((current) => current.some((entry) => entry.configId === item.configId) ? current : [...current, item]);
  };

  // Reads the newest Configs from the V4 Registry. With `autoPick` it keeps reading (up to three batches) until it
  // finds one the launch path accepts, then selects and inspects it.
  const scanConfigs = async (autoPick) => {
    setFinding(true);
    setFinderError('');
    try {
      let state = scan || await startConfigScan();
      const rounds = autoPick ? 3 : 1;
      for (let round = 0; round < rounds; round += 1) {
        const result = await readConfigBatch(state, collect);
        state = { blockNumber: state.blockNumber, cursor: result.cursor };
        setScan(state);
        const first = result.items.find((item) => item.usable);
        if (autoPick && first) {
          pickConfig(first.configId);
          return;
        }
        if (state.cursor === '0') break;
      }
      if (autoPick) setFinderError('No launchable Config was found among the newest entries. Open "More options" to scan older Configs or enter a Config ID.');
    } catch (cause) {
      setFinderError(cause?.shortMessage || cause?.message || 'Configs could not be read from the registry.');
    } finally {
      setFinding(false);
    }
  };

  // Pick a launchable Config automatically when the page opens, unless one is already chosen.
  useEffect(() => {
    if (autoStarted.current || form.configId || configReview) return;
    autoStarted.current = true;
    void scanConfigs(true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const config = configReview?.entry?.config;
  const identity = configReview?.entry?.identity || {};
  const liquidity = config?.liquidityDistribution || {};
  const matched = Boolean(configReview && String(configReview.configId) === String(form.configId));
  const usable = Boolean(matched && configReview.entry.enabled && Number(form.decimals) === Number(config.tokenDecimals));
  const scanDone = Boolean(scan && scan.cursor === '0');

  let logoUrl = '';
  let logoError = '';
  try { logoUrl = normalizeImageUrl(form.logoUrl); } catch (cause) { logoError = cause.message; }
  useEffect(() => { setLogoFailed(false); }, [logoUrl]);

  const nameOk = form.name.trim().length >= 2;
  const symbolOk = isValidTokenSymbol(form.symbol);

  // The metadata link is generated from the token fields, so nobody has to host a JSON file. A custom link typed
  // under "More options" takes over until it is cleared.
  useEffect(() => {
    if (customMetadata) return;
    let uri = '';
    try {
      uri = buildMetadataUri({ name: form.name, symbol: form.symbol, description: form.description, image: form.logoUrl });
    } catch {
      uri = '';
    }
    if (uri !== form.metadataURI) update('metadataURI', uri);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.name, form.symbol, form.description, form.logoUrl, customMetadata, form.metadataURI]);

  const missing = [];
  if (!nameOk) missing.push('Enter a token name (at least 2 characters).');
  if (!symbolOk) missing.push('Enter a symbol with 2–12 letters or numbers.');
  if (logoError) missing.push(logoError);
  if (!usable) missing.push(finding || busy ? 'Wait while a launchable Config is found and checked.' : 'A launchable Config is not ready yet. Use "Try Again" below.');

  let configStatus;
  if (usable) configStatus = 'Config #' + configReview.configId + ' is ready for your token.';
  else if (finding || busy) configStatus = finding ? 'Finding a launchable Config…' : 'Checking Config #' + form.configId + '…';
  else if (finderError) configStatus = finderError;
  else if (error) configStatus = error;
  else configStatus = 'No Config has been checked yet.';

  return (
    <div className="page-stack">
      <SectionTitle kicker="TOKEN SETUP / 02" title="Create Your Token" description="Name your token, add a logo and press the button. Your token is created on the GIWA Sepolia test network." right={<Status tone={usable && nameOk && symbolOk ? 'success' : 'neutral'}>{usable && nameOk && symbolOk ? 'Ready to Create' : 'Setup in Progress'}</Status>} />

      <div className="studio-grid token-studio-grid">
        <Panel className="token-studio-info-panel" eyebrow="YOUR TOKEN" title="Name, Symbol and Logo">
          <div className="form-grid token-studio-form-grid">
            <Field className="token-studio-field" label="Token Name">
              <input value={form.name} onChange={(event) => update('name', event.target.value)} placeholder="e.g. Blue Current" maxLength={64} autoComplete="off" />
            </Field>
            <Field className="token-studio-field" label="Token Symbol" hint="2–12 letters or numbers">
              <input value={form.symbol} onChange={(event) => update('symbol', event.target.value.toUpperCase())} placeholder="e.g. BLUE" maxLength={12} autoComplete="off" />
            </Field>
            <Field label="Logo Link (Optional)" className="token-studio-field token-studio-field--full field-full" hint="Paste a link to a PNG or JPG image that starts with https. Uploading a photo directly is not available yet.">
              <div className="logo-row">
                {logoUrl && !logoFailed
                  ? <img className="logo-preview" src={logoUrl} alt="Logo preview" referrerPolicy="no-referrer" onError={() => setLogoFailed(true)} />
                  : <span className="logo-preview logo-preview--empty" aria-hidden="true"><Icon name="token" size={22} /></span>}
                <input value={form.logoUrl} onChange={(event) => update('logoUrl', event.target.value)} placeholder="https://…/logo.png" autoComplete="off" spellCheck="false" />
              </div>
            </Field>
            {logoError && <div className="field-feedback token-studio-field--full field-full" role="alert">{logoError}</div>}
            {logoFailed && !logoError && <div className="field-feedback token-studio-field--full field-full" role="alert">This image could not be loaded. Check the link.</div>}
          </div>
        </Panel>

        <Panel className="token-card-panel token-studio-preview-panel" eyebrow="LIVE PREVIEW" title="Token Preview">
          <div className="token-preview-card">
            <div className="token-preview-top"><span className="token-chip">TOKEN / V4</span><span className="preview-glow" /></div>
            {logoUrl && !logoFailed
              ? <img className="token-logo" src={logoUrl} alt="" referrerPolicy="no-referrer" />
              : <div className="token-monogram">{(form.symbol || 'AB').slice(0, 2).toUpperCase()}</div>}
            <h3>{form.name || 'Your Token Name'}</h3>
            <div className="token-symbol">{form.symbol ? '$' + form.symbol : '$SYMBOL'}</div>
            <p>{form.description || 'Your token will be created on GIWA Sepolia.'}</p>
            <div className="token-preview-meta"><span>NETWORK</span><strong>GIWA Sepolia</strong></div>
            <div className="token-preview-meta"><span>CONFIG</span><strong>{usable ? '#' + configReview.configId : 'Preparing'}</strong></div>
          </div>
        </Panel>

        <Panel className="studio-grid-full" eyebrow="CREATE" title="Create My Token">
          <div className={'config-status' + (usable ? ' is-ready' : '')} role="status">
            <Icon name={usable ? 'check' : 'clock'} size={16} />
            <span>{configStatus}</span>
            {!usable && !finding && !busy && <Button variant="secondary" onClick={() => void scanConfigs(true)} icon="refresh">Try Again</Button>}
          </div>
          {notice && usable && <div className="inline-success" role="status"><Icon name="check" size={16} />{notice}</div>}
          {error && !usable && !busy && <div className="inline-error" role="alert"><Icon name="shield" size={16} />{error}</div>}

          {missing.length > 0 && (
            <div className="inline-warning" role="status">
              <strong>Still needed:</strong>
              {missing.map((item) => <div key={item}>• {item}</div>)}
            </div>
          )}

          <div className="form-actions">
            <Button variant="secondary" onClick={onSaveDraft} icon="vault">Save Draft</Button>
            {walletAddress
              ? <Button onClick={onPreview} disabled={missing.length > 0 || busy} icon="arrow">Create My Token</Button>
              : <Button onClick={onConnect} icon="wallet">Connect Wallet to Continue</Button>}
          </div>
          <p className="config-finder-note">Next you will see a summary of the transaction. Your wallet only opens after you confirm it.</p>
        </Panel>

        <details className="studio-help studio-grid-full">
          <summary>More options (description, Config, advanced) <Icon name="chevron" size={15} /></summary>

          <div className="form-grid token-studio-form-grid">
            <Field label="Description (Optional)" className="token-studio-field token-studio-field--full field-full" hint="Included in your token's metadata. Up to 280 characters.">
              <textarea value={form.description} onChange={(event) => update('description', event.target.value)} placeholder="What is this token for?" rows={3} maxLength={280} />
            </Field>
            <Field label="Custom Metadata Link" className="token-studio-field token-studio-field--full field-full" hint="Leave empty to use the automatic link. Only fill this in if you host your own metadata file (HTTPS, IPFS or Arweave).">
              <input
                value={customMetadata ? form.metadataURI : ''}
                onChange={(event) => { setCustomMetadata(event.target.value.trim() !== ''); update('metadataURI', event.target.value); }}
                placeholder={form.metadataURI || 'Automatic'}
                autoComplete="off"
                spellCheck="false"
              />
            </Field>
          </div>

          <div className="config-finder">
            <div className="config-select-row">
              <Field label="Config ID" hint="Chosen for you automatically. Change it only if you know which Config you want.">
                <input value={form.configId} onChange={(event) => update('configId', event.target.value.replace(/[^\d]/g, ''))} inputMode="numeric" placeholder="e.g. 12" autoComplete="off" />
              </Field>
              <Button onClick={() => void onInspectConfig(form.configId)} disabled={busy || !form.configId} icon="shield">{busy ? 'Inspecting…' : 'Inspect Config'}</Button>
            </div>
            {!scanDone && (
              <Button variant="secondary" onClick={() => void scanConfigs(false)} disabled={finding} icon="search">
                {finding ? 'Reading Configs…' : scan ? 'Scan Older Configs' : 'List Recent Configs'}
              </Button>
            )}
            {foundConfigs.length > 0 && (
              <div className="config-finder-list">
                {foundConfigs.map((item) => (
                  <div className="config-finder-row" key={item.configId}>
                    <div>
                      <strong>Config #{item.configId}</strong>
                      <small>{item.usable ? 'Concentrated · WETH · ' + item.tokenDecimals + ' decimals' : item.reasons.join(' · ')}</small>
                    </div>
                    <Status tone={item.usable ? 'success' : 'neutral'}>{item.usable ? 'Launchable' : 'Not Usable'}</Status>
                    {item.usable && <Button variant="secondary" onClick={() => pickConfig(item.configId)}>Use Config</Button>}
                  </div>
                ))}
              </div>
            )}
            {scanDone && <p className="config-finder-note">All Configs in the registry have been read.</p>}
            {Number(form.configId) === 6 && <div className="inline-error" role="alert"><Icon name="shield" size={16} />Config #6 is affected and blocked for new launches on this GIWA registry.</div>}
          </div>

          {matched && (
            <details className="studio-help">
              <summary>View the full Config settings <Icon name="chevron" size={15} /></summary>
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
                <div><small>Config Hash</small><strong className="mono hash-wrap">{String(configReview.entry.configHash)}</strong></div>
              </div>
              <details className="raw-details">
                <summary>View Full SDK Config and Curve Segments <Icon name="chevron" size={15} /></summary>
                <pre>{safeJson({ config, segments: configReview.entry.segments ?? [], identity })}</pre>
              </details>
              <div className="inline-warning">
                An enabled Config and a successful read do not guarantee that a launch can graduate successfully. This application does not calculate or certify the Config's economics. Review them against the official SDK guide.
              </div>
            </details>
          )}
        </details>
      </div>
    </div>
  );
}
