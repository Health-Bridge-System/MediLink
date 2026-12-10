import { useRef, useState } from 'react';

// Getting images into the PACS for a study: upload DICOM files (or a folder),
// or generate synthetic test images for the demo.
export default function PacsActions({ study, client, onDone, notify, compact = false, hasImages = false }) {
  const fileRef = useRef(null);
  const dirRef = useRef(null);
  const [busy, setBusy] = useState(null);

  const upload = async (fileList) => {
    const files = [...fileList].filter((f) => !/^(\.|DICOMDIR$)/i.test(f.name));
    if (!files.length) return;
    const studies = new Set();
    let skipped = 0;
    try {
      for (let i = 0; i < files.length; i++) {
        setBusy(`Uploading ${i + 1} / ${files.length}`);
        try {
          const out = await client.upload(`/dicom/studies/${study.id}/instances`, files[i]);
          studies.add(out.orthancStudyId);
        } catch (err) {
          if (err.status !== 400) throw err;
          skipped++;
        }
      }
      if (!studies.size) throw new Error('None of the files was a readable DICOM image');
      setBusy('Linking to the study and running CDSS…');
      await client.post(`/dicom/studies/${study.id}/attach`, { orthancStudyIds: [...studies] });
      notify?.success(`${files.length - skipped} image(s) stored in the PACS${skipped ? ` · ${skipped} skipped` : ''}`);
      onDone?.();
    } catch (err) {
      notify?.error('Upload failed', err.message);
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
      if (dirRef.current) dirRef.current.value = '';
    }
  };

  const demo = async () => {
    setBusy('Generating synthetic images and running CDSS…');
    try {
      await client.post(`/dicom/studies/${study.id}/demo`);
      notify?.success('Synthetic test images stored in the PACS');
      onDone?.();
    } catch (err) {
      notify?.error('Could not generate images', err.message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={`v3-pacs${compact ? ' compact' : ''}`}>
      <input ref={fileRef} type="file" multiple accept=".dcm,.dicom,application/dicom" hidden onChange={(e) => upload(e.target.files)} />
      <input ref={dirRef} type="file" multiple hidden webkitdirectory="" directory="" onChange={(e) => upload(e.target.files)} />
      <div className="v3-chips">
        <button className="tool-btn" disabled={!!busy} onClick={() => fileRef.current.click()}>
          Upload DICOM files
        </button>
        <button className="tool-btn" disabled={!!busy} onClick={() => dirRef.current.click()}>
          Upload folder
        </button>
        {!hasImages && (
          <button className="tool-btn" disabled={!!busy} onClick={demo} title="Creates phantom images with this study's UIDs. No patient data.">
            Generate test images
          </button>
        )}
      </div>
      {busy && <div className="v3-busy">{busy}</div>}
    </div>
  );
}
