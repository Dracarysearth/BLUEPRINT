import React, { useEffect, useRef, useState } from 'react';
import { Panel, SectionTitle, Field, Button } from '../components/Primitives.jsx';
import Icon from '../components/Icons.jsx';
import { normalizeImageUrl } from '../lib/metadata.js';
import { preparePhoto, uploadLogo } from '../lib/image.js';
import { isValidTokenSymbol } from '../lib/validation.js';

// The whole page is one small form. It does no network work until a photo is chosen or the button is pressed.
export default function TokenStudio({
  form, setForm, walletAddress, onConnect, onCreateToken, onSaveDraft, busy, progress, error,
}) {
  const [photoError, setPhotoError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const fileInput = useRef(null);

  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  let logo = '';
  let logoError = '';
  try { logo = normalizeImageUrl(form.logoUrl); } catch (cause) { logoError = cause.message; }
  useEffect(() => { setLogoFailed(false); }, [logo]);

  const nameOk = form.name.trim().length >= 2;
  const symbolOk = isValidTokenSymbol(form.symbol);
  const ready = nameOk && symbolOk && !logoError && !uploading;

  const choosePhoto = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setPhotoError('');
    setUploading(true);
    try {
      const picture = await preparePhoto(file);
      update('logoUrl', await uploadLogo(picture));
    } catch (cause) {
      setPhotoError(cause?.message || 'This picture could not be used.');
    } finally {
      setUploading(false);
    }
  };

  const hint = !form.name.trim() && !form.symbol.trim()
    ? ''
    : !nameOk
      ? 'The name needs at least 2 characters.'
      : !symbolOk
        ? 'The symbol needs 2 to 12 letters or numbers.'
        : '';

  return (
    <div className="page-stack">
      <SectionTitle kicker="CREATE" title="Create Your Token" description="Name it, add a picture and press the button. Your token is created on the GIWA Sepolia test network." />

      <Panel className="simple-create">
        <div className="simple-create-logo">
          {logo && !logoFailed
            ? <img className="logo-preview logo-preview--large" src={logo} alt="Your token logo" referrerPolicy="no-referrer" onError={() => setLogoFailed(true)} />
            : <span className="logo-preview logo-preview--large logo-preview--empty" aria-hidden="true"><Icon name="token" size={30} /></span>}
          <div className="simple-create-logo-actions">
            <input ref={fileInput} type="file" accept="image/*" onChange={choosePhoto} hidden />
            <Button variant="secondary" onClick={() => fileInput.current?.click()} disabled={uploading} icon="plus">{uploading ? 'Uploading…' : logo ? 'Change Photo' : 'Choose a Photo'}</Button>
            {logo && !uploading && <button type="button" className="text-button" onClick={() => update('logoUrl', '')}>Remove</button>}
            <small>Optional. Your picture is stored publicly so wallets and explorers can show it.</small>
          </div>
        </div>
        {(photoError || logoError) && <div className="field-feedback" role="alert">{photoError || logoError}</div>}

        <div className="simple-create-fields">
          <Field label="Token Name">
            <input value={form.name} onChange={(event) => update('name', event.target.value)} placeholder="e.g. Blue Current" maxLength={64} autoComplete="off" />
          </Field>
          <Field label="Token Symbol">
            <input value={form.symbol} onChange={(event) => update('symbol', event.target.value.toUpperCase())} placeholder="e.g. BLUE" maxLength={12} autoComplete="off" />
          </Field>
        </div>
        {hint && <div className="field-feedback" role="status">{hint}</div>}

        {busy && progress && (
          <div className="config-status" role="status"><Icon name="clock" size={16} /><span>{progress} This can take up to a minute.</span></div>
        )}
        {error && !busy && <div className="inline-error" role="alert"><Icon name="shield" size={16} />{error}</div>}

        <div className="simple-create-actions">
          {walletAddress
            ? <Button block onClick={onCreateToken} disabled={!ready || busy} icon="arrow">{busy ? 'Preparing…' : 'Create My Token'}</Button>
            : <Button block onClick={onConnect} icon="wallet">Connect Wallet to Continue</Button>}
          <button type="button" className="text-button" onClick={onSaveDraft} disabled={busy || !form.name.trim()}>Save as draft</button>
        </div>
        <p className="config-finder-note">You will see a summary first. Your wallet only opens after you confirm.</p>
      </Panel>
    </div>
  );
}
