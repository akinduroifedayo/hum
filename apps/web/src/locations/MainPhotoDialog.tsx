import {
  type AssetDetail,
  type AssetPhotoChoice,
  type AssetPhotos,
  type AssetRow,
  type MainPhoto,
  mainPhotoMimeTypes,
  titleFromFileName,
} from "@hum/session";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { RadioChoice, RadioGroup } from "@/radio.tsx";
import { Modal } from "../asset-types/TypeDialogs.tsx";
import type { AssetsResult } from "../assets-api.ts";
import { mainPhotoCopy as words } from "../assets-copy.ts";
import type { DocumentsFailure } from "../documents-api.ts";
import {
  contentPath,
  percentOf,
  prepareFile,
  type UploadPorts,
  uploadFile,
} from "../documents-model.ts";
import { Icon } from "../shell/Icon.tsx";

export interface MainPhotoAccess {
  photos(assetId: string): Promise<AssetsResult<AssetPhotos>>;
  choose(
    assetId: string,
    photo: MainPhoto | null,
  ): Promise<AssetsResult<AssetDetail>>;
  /**
   * Keeps a new image as one of the asset's documents, the verified-file
   * pipeline every document uses; absent for people who can't add documents.
   */
  upload?: (assetId: string, title: string) => UploadPorts<DocumentsFailure>;
}

const sameChoice = (a: MainPhoto | null, b: MainPhoto | null) =>
  a?.kind === b?.kind && a?.id === b?.id;

/** A photo's radio value: its kind and id, unique across both kinds. */
const keyOf = (photo: MainPhoto) => `${photo.kind}:${photo.id}`;

const thumbOf = (photo: MainPhoto) =>
  photo.kind === "media"
    ? `/api/media/${encodeURIComponent(photo.id)}/content`
    : contentPath(photo.id);

type Load =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "loaded"; value: AssetPhotos };

/**
 * Main photo (#298): the asset's verified work photos and image documents,
 * newest first, the current one checked; Upload a photo keeps a new image
 * as a document and picks it in the same step; Clear goes back to the type
 * icon. Only someone who may edit the asset sees any of it.
 */
export function MainPhotoDialog({
  asset,
  timeZone,
  access,
  onClose,
  onChanged,
}: {
  asset: AssetRow;
  timeZone: string;
  access: MainPhotoAccess;
  onClose: () => void;
  onChanged: (text: string) => void;
}) {
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState<MainPhoto | null>(null);
  const [busy, setBusy] = useState<false | "saving" | number>(false);
  const [problem, setProblem] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const legendId = useId();

  useEffect(() => {
    let live = true;
    void attempt;
    setLoad({ kind: "loading" });
    access.photos(asset.id).then((result) => {
      if (!live) return;
      if (!result.ok) return setLoad({ kind: "failed" });
      setLoad({ kind: "loaded", value: result.value });
      setPicked(result.value.main_photo);
    });
    return () => {
      live = false;
    };
  }, [access, asset.id, attempt]);

  const current = load.kind === "loaded" ? load.value.main_photo : null;
  const mayEdit = load.kind === "loaded" && load.value.may_edit;

  const save = async (photo: MainPhoto | null, done: string) => {
    setBusy("saving");
    setProblem(null);
    const result = await access.choose(asset.id, photo);
    setBusy(false);
    if (result.ok) {
      onChanged(done);
      return onClose();
    }
    setProblem(
      result.error.error === "asset_photo_unavailable"
        ? words.unavailable
        : result.error.error === "no_connection"
          ? words.noConnection
          : words.saveFailed,
    );
    if (result.error.error === "asset_photo_unavailable")
      setAttempt((n) => n + 1);
  };

  const upload = async (file: File | undefined) => {
    const ports = access.upload;
    if (!file || !ports) return;
    setBusy(0);
    setProblem(null);
    let sent: Awaited<ReturnType<typeof uploadFile<DocumentsFailure>>>;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const prepared = await prepareFile(
        { name: file.name, type: file.type, size: file.size, bytes },
        crypto.randomUUID(),
      );
      sent = await uploadFile(
        prepared,
        ports(asset.id, titleFromFileName(file.name)),
        (n) => setBusy(percentOf(n, file.size)),
      );
    } catch {
      setBusy(false);
      return setProblem(words.uploadFailed);
    }
    if (!sent.ok) {
      setBusy(false);
      return setProblem(
        sent.error.error === "no_connection"
          ? words.noConnection
          : sent.error.error === "file_too_large"
            ? words.tooLarge
            : words.uploadFailed,
      );
    }
    await save(
      { kind: "document_version", id: sent.value.version_id },
      words.chosen(asset.name),
    );
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!mayEdit || !picked || sameChoice(picked, current)) return;
    void save(picked, words.chosen(asset.name));
  };

  const photos = load.kind === "loaded" ? load.value.photos : [];
  const sending = busy !== false;
  return (
    <Modal
      width={520}
      className="asset-photo-dialog"
      title={words.title}
      intro={asset.name}
      busy={sending}
      onClose={onClose}
      onSubmit={onSubmit}
      body={
        load.kind === "loading" ? (
          <p className="at-help" role="status">
            {words.loading}
          </p>
        ) : load.kind === "failed" ? (
          <div className="loc-failed" role="alert">
            <p>{words.loadFailed}</p>
            <button
              type="button"
              className="hum-btn hum-btn--secondary"
              onClick={() => setAttempt((n) => n + 1)}
            >
              {words.retry}
            </button>
          </div>
        ) : !mayEdit ? (
          <p className="at-help">{words.readOnly}</p>
        ) : (
          <>
            {photos.length > 0 ? (
              <RadioGroup
                aria-labelledby={legendId}
                name="asset-main-photo"
                value={picked ? keyOf(picked) : null}
                onChange={(key) =>
                  setPicked(
                    photos.find((choice) => keyOf(choice.photo) === key)
                      ?.photo ?? null,
                  )
                }
                isDisabled={sending}
                optionsClassName=""
              >
                <fieldset
                  role="presentation"
                  className="asset-choices"
                  disabled={sending}
                >
                  <legend id={legendId} className="sr-only">
                    {words.title}
                  </legend>
                  {photos.map((choice) => (
                    <PhotoChoice
                      key={keyOf(choice.photo)}
                      choice={choice}
                      timeZone={timeZone}
                      current={sameChoice(choice.photo, current)}
                      checked={sameChoice(choice.photo, picked)}
                    />
                  ))}
                </fieldset>
              </RadioGroup>
            ) : (
              <p className="at-help">{words.none}</p>
            )}
            {access.upload ? (
              <div className="asset-photo-upload">
                <input
                  ref={fileRef}
                  type="file"
                  accept={mainPhotoMimeTypes.join(",")}
                  aria-label={words.upload}
                  hidden
                  disabled={sending}
                  onChange={(e) => {
                    void upload(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  className="hum-btn hum-btn--secondary"
                  disabled={sending}
                  onClick={() => fileRef.current?.click()}
                >
                  <Icon id="image" size={15} />
                  {typeof busy === "number"
                    ? words.uploading(busy)
                    : words.upload}
                </button>
                <span className="at-help">{words.uploadHelp}</span>
              </div>
            ) : null}
          </>
        )
      }
      note={problem ?? (mayEdit ? words.note : null)}
      actions={
        <>
          {mayEdit && current ? (
            <button
              type="button"
              className="hum-btn hum-btn--secondary asset-photo-clear"
              disabled={sending}
              onClick={() =>
                void save(
                  null,
                  words.cleared(asset.name, asset.asset_type_id !== null),
                )
              }
            >
              {words.clear}
            </button>
          ) : null}
          <button
            type="button"
            className="hum-btn hum-btn--secondary"
            disabled={sending}
            onClick={onClose}
          >
            {words.cancel}
          </button>
          {mayEdit ? (
            <button
              type="submit"
              className="hum-btn hum-btn--primary"
              disabled={sending || !picked || sameChoice(picked, current)}
            >
              {busy === "saving" ? words.saving : words.use}
            </button>
          ) : null}
        </>
      }
    />
  );
}

function PhotoChoice({
  choice,
  timeZone,
  current,
  checked,
}: {
  choice: AssetPhotoChoice;
  timeZone: string;
  current: boolean;
  checked: boolean;
}) {
  // A work photo reads `WO-12 · Photo 2`, a document image `Version 3` (#298).
  const source =
    choice.number === null
      ? choice.code
      : choice.code === null
        ? words.version(choice.number)
        : `${choice.code} · ${words.photo(choice.number)}`;
  return (
    <RadioChoice
      className={`asset-choice asset-photo-choice${checked ? " is-chosen" : ""}`}
      value={keyOf(choice.photo)}
    >
      <img
        className="asset-photo-thumb"
        src={thumbOf(choice.photo)}
        alt=""
        width={40}
        height={40}
        loading="lazy"
        decoding="async"
      />
      <span>
        <span className="asset-choice-title">
          {choice.title}
          {current ? <span className="at-tag">{words.current}</span> : null}
        </span>
        <span className="at-help">
          {[source, words.verified(choice.added_at, timeZone)]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </span>
      {checked ? <Icon id="check" size={16} /> : null}
    </RadioChoice>
  );
}
