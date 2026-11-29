import { computed } from 'vue'
import { isEmptyValue, valueError } from '@/domain/fields/fieldWidget'
import { useSession } from '@/stores/session'
import { loadCatalogue, useCatalogue, type Catalogue } from './catalogue'
import { localDb, type PgpmDb, type StoredRow } from './db'
import type { FilePipeline, HeldFile } from './files'
import { assignPerson, createItem, fileIdsIn, titleError } from './items'
import { plainJson, type OutboxEntry } from './outbox'
import { inTransaction, type Repo, type RepoTransaction } from './repo'
import { loadRoles, roleNamed } from './roles'
import type {
  FieldDefinitionRow,
  FieldValueRow,
  FileRow,
  InitiativeFormFieldRow,
  InitiativeFormGroupRow,
  InitiativeFormRow,
  InitiativeFormShareRow,
  ItemRow,
  PersonRow,
  SectionRow,
  Stored,
} from './rows'
import { setUpItem } from './templates'
import { useLive } from './useLive'

/**
 * Initiatives on the device (doc 20 §6.3–§6.5): the forms one submits with – `initiative_forms` with their fields,
 * shares (*Goes to*) and groups (*Available to*), synced read-only configuration every user receives – and the
 * submission: the whole initiative in one outbox batch, offline too. The server checks again what it must (the right,
 * the form available to the user, the daily limit), forces the form's status and shares, and adds the sections the
 * submitter can't see (`ItemCompletion`). A submission's drafts are kept on this device per form, its files held with
 * them; one the server refused at the push becomes a draft again ({@link keepRefusedInitiative}).
 */

/** The role the submission assigns to the submitter's person (doc 20 §6.5): it grants *report* and receives requests. */
export const SUBMITTER_ROLE = 'Submitter'

/** A field of a form, with its definition and section as the user sees them. */
export interface InitiativeFormField {
  /** The form's row: how it is used (`ask`, `require`, `preset`), the preset's value, the order. */
  row: InitiativeFormFieldRow
  field: FieldDefinitionRow
  section: SectionRow
}

/** A form with everything a submission needs. */
export interface InitiativeForm {
  form: InitiativeFormRow
  /**
   * Its fields in order: those whose definitions are on the device (the user sees them), not archived and no score, of
   * sections that apply to initiatives and aren't archived.
   */
  fields: InitiativeFormField[]
  /** Where its initiatives go: each gets exactly these shares (*Goes to*). */
  shares: InitiativeFormShareRow[]
  /** Who may submit with it (*Available to*); empty: everyone with *Initiatives: Create* (decision #14). */
  groupIds: string[]
}

export interface InitiativeFormSet {
  /** The live forms that aren't archived, in order: those one may submit with. */
  forms: InitiativeForm[]
  /** Every live form, archived ones too (an initiative names its form), by id. */
  byId: ReadonlyMap<string, InitiativeForm>
}

export interface InitiativeFormRows {
  forms: readonly InitiativeFormRow[]
  fields: readonly InitiativeFormFieldRow[]
  shares: readonly InitiativeFormShareRow[]
  groups: readonly InitiativeFormGroupRow[]
}

const live = <T extends { deleted?: boolean }>(rows: readonly T[]): T[] => rows.filter((r) => !r.deleted)

const byOrder = <T extends { sortOrder: number; id: string }>(a: T, b: T) =>
  a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** The forms from their rows and the catalogue the user sees (pure). */
export function buildInitiativeForms(rows: InitiativeFormRows, catalogue: Catalogue): InitiativeFormSet {
  const all = live(rows.forms).sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1),
  )
  const byId = new Map<string, InitiativeForm>(
    all.map((form) => [form.id, { form, fields: [], shares: [], groupIds: [] }]),
  )
  for (const row of live(rows.fields).sort(byOrder)) {
    const form = byId.get(row.formId)
    const field = catalogue.fieldById.get(row.fieldId)
    const section = field ? catalogue.sectionById.get(field.sectionId) : undefined
    if (!form || !field || !section || field.isArchived || field.type === 'score') continue
    if (section.isArchived || !section.appliesTo.includes('initiative')) continue
    form.fields.push({ row, field, section })
  }
  for (const share of live(rows.shares)) byId.get(share.formId)?.shares.push(share)
  for (const group of live(rows.groups)) byId.get(group.formId)?.groupIds.push(group.groupId)
  return { forms: all.filter((f) => !f.isArchived).map((f) => byId.get(f.id)!), byId }
}

export const emptyInitiativeForms: InitiativeFormSet = { forms: [], byId: new Map() }

/** The forms from a database (inside a repository transaction too). */
export function loadInitiativeForms(db: PgpmDb): Promise<InitiativeFormSet> {
  return inTransaction(readForms(db))
}

async function readForms(db: PgpmDb): Promise<InitiativeFormSet> {
  // Dexie promises (not async helpers), so that a repository transaction keeps its zone.
  const all = <T>(table: string) => db.synced(table).toArray() as unknown as Promise<T[]>
  const rows: InitiativeFormRows = {
    forms: await all<InitiativeFormRow>('initiative_forms'),
    fields: await all<InitiativeFormFieldRow>('initiative_form_fields'),
    shares: await all<InitiativeFormShareRow>('initiative_form_shares'),
    groups: await all<InitiativeFormGroupRow>('initiative_form_groups'),
  }
  return buildInitiativeForms(rows, await loadCatalogue(db))
}

/** The forms with their fields, shares and groups, live (archived ones in `byId` only). */
export function useInitiativeForms() {
  const all =
    <T>(table: string) =>
    async () =>
      (await localDb().synced(table).toArray()) as unknown as T[]
  const forms = useLive(all<InitiativeFormRow>('initiative_forms'), [] as InitiativeFormRow[])
  const fields = useLive(all<InitiativeFormFieldRow>('initiative_form_fields'), [] as InitiativeFormFieldRow[])
  const shares = useLive(all<InitiativeFormShareRow>('initiative_form_shares'), [] as InitiativeFormShareRow[])
  const groups = useLive(all<InitiativeFormGroupRow>('initiative_form_groups'), [] as InitiativeFormGroupRow[])
  const { catalogue, loaded: catalogueLoaded } = useCatalogue()
  const set = computed(() =>
    buildInitiativeForms(
      { forms: forms.value.value, fields: fields.value.value, shares: shares.value.value, groups: groups.value.value },
      catalogue.value,
    ),
  )
  const loaded = computed(
    () =>
      forms.loaded.value && fields.loaded.value && shares.loaded.value && groups.loaded.value && catalogueLoaded.value,
  )
  return { forms: set, loaded }
}

/**
 * The forms a user may submit with (doc 20 §6.4, as the server's `InitiativeRules.AvailableForms`): those without
 * *Available to* groups or with one of the user's; an admin every one; nobody without *Initiatives: Create*.
 */
export function formsAvailableTo(
  forms: readonly InitiativeForm[],
  user: { isAdmin: boolean; groupIds: readonly string[]; maySubmit: boolean },
): InitiativeForm[] {
  if (user.isAdmin) return [...forms]
  if (!user.maySubmit) return []
  const mine = new Set(user.groupIds)
  return forms.filter((f) => !f.groupIds.length || f.groupIds.some((g) => mine.has(g)))
}

/** The forms the signed-in user may submit with, live, in order (the submit button, the chooser). */
export function useFormsAvailableToMe() {
  const session = useSession()
  const { forms: set, loaded } = useInitiativeForms()
  const forms = computed(() =>
    formsAvailableTo(set.value.forms, {
      isAdmin: session.isAdmin,
      groupIds: session.groupIds,
      maySubmit: session.allows(['Initiatives', 'Create']),
    }),
  )
  return { forms, loaded }
}

/** What a form calls the title and the description (null: *Title*, *Description*). */
export function formLabels(form: Pick<InitiativeFormRow, 'titleLabel' | 'descriptionLabel'>): {
  title: string
  description: string
} {
  return { title: form.titleLabel?.trim() || 'Title', description: form.descriptionLabel?.trim() || 'Description' }
}

/** The fields a submitter fills in (asked or required), in order; presets are set without asking. */
export function askedFields(form: InitiativeForm): InitiativeFormField[] {
  return form.fields.filter((f) => f.row.mode !== 'preset')
}

/** The values the form's asked fields start with: each field's own default (by field id), where it has one. */
export function initialValues(form: InitiativeForm): Record<string, unknown> {
  return Object.fromEntries(
    askedFields(form)
      .filter(
        (f) =>
          !isEmptyValue(f.field.defaultValue) && !valueError({ ...f.field, required: false }, f.field.defaultValue),
      )
      .map((f) => [f.field.id, f.field.defaultValue]),
  )
}

// --- submitting (doc 20 §6.3) ---------------------------------------------------------------------------------------

/** What the submitter filled in. */
export interface InitiativeSubmission {
  title: string
  /** Markdown; empty: none. */
  description?: string | null
  /**
   * The values of the form's asked and required fields, by field id (as `field_values.value`); empty ones are left out.
   * Others are ignored: presets are the form's.
   */
  values?: Readonly<Record<string, unknown>>
  /**
   * The files held for the submission's draft (`files.heldSink`): attachments – only where the form allows them – and
   * images the description or a Markdown field shows (those no text names are left behind, for the caller's
   * `files.dropHeld`).
   */
  files?: readonly HeldFile[]
  /**
   * The submitter's own person (`session.personId`): assigned as *Submitter* when the role is on the device – its row
   * need not be (a user without data has no persons here; the reconcile brings it once the pull names it), unless the
   * device knows it was deleted.
   */
  personId?: string | null
}

/** A submission refused before anything was written: what is wrong, by `title`, `description`, a field id or `files`. */
export class SubmissionError extends Error {
  constructor(
    readonly errors: Readonly<Record<string, string>>,
    /** The labels of the required ones left empty, in the form's order. */
    readonly missing: readonly string[],
  ) {
    super(missing.length ? `Missing: ${missing.join(', ')}.` : (Object.values(errors)[0] ?? 'Not submitted.'))
    this.name = 'SubmissionError'
  }
}

/**
 * What keeps a submission from going out, by `title`, `description`, a field's id or `files` (empty: nothing), and the
 * required ones left empty by their labels: the title, the description where the form requires it, the fields it
 * requires (mode `require`); values the field refuses (as the server checks them); attachments the form doesn't take.
 */
export function submissionErrors(
  form: InitiativeForm,
  input: InitiativeSubmission,
): { errors: Record<string, string>; missing: string[] } {
  const errors: Record<string, string> = {}
  const missing: string[] = []
  const labels = formLabels(form.form)
  const title = titleError(input.title ?? '')
  if (title) {
    errors.title = title
    if (!input.title?.trim()) missing.push(labels.title)
  }
  if (form.form.descriptionRequired && isEmptyValue(input.description)) {
    errors.description = `${labels.description} is required.`
    missing.push(labels.description)
  }
  for (const { row, field } of askedFields(form)) {
    const value = input.values?.[field.id]
    if (isEmptyValue(value)) {
      if (row.mode !== 'require') continue
      errors[field.id] = `${field.label} is required.`
      missing.push(field.label)
      continue
    }
    const error = valueError({ ...field, required: false }, value)
    if (error) errors[field.id] = error
  }
  if (!form.form.allowFiles && (input.files ?? []).some((f) => f.purpose !== 'embedded'))
    errors.files = `${form.form.name} takes no attachments.`
  return { errors, missing }
}

/**
 * Submits an initiative with a form (doc 20 §6.3), on the device – offline too – in one outbox batch, in this order:
 *
 * 1. the item: type `initiative`, the title and description, `initiativeFormId`, the form's default status (for the
 *    display until the server's row arrives: the server sets it itself), no colour;
 * 2. the form's shares, exactly (group and access – the server adds them itself and merges these into its own);
 * 3. the sections: those of the form's fields in the form's order, then those default for initiatives the user sees
 *    (`setUpItem`);
 * 4. the field values: the submitter's values of asked and required fields and the presets' values, then the fields'
 *    own defaults – not in sections the user may not edit, as the create dialog does;
 * 5. the *Submitter* assignment of the submitter's person, when the role (a live one of that name) is on the device
 *    and the person isn't known as deleted;
 * 6. the files: attachments (if the form allows them) and the images the texts show, released from the draft.
 *
 * Refused with a {@link SubmissionError} naming what is missing or wrong ({@link submissionErrors}) before anything is
 * written. Answers the new initiative; its key is pending until the first sync. The caller drops its draft and the held
 * files left behind (`files.dropHeld`).
 */
export async function submitInitiative(
  deps: { repo: Repo; files?: Pick<FilePipeline, 'releaseHeld'> },
  form: InitiativeForm,
  input: InitiativeSubmission,
): Promise<Stored<ItemRow>> {
  if (form.form.deleted || form.form.isArchived) throw new Error(`The form ${form.form.name} is no longer offered.`)
  const { errors, missing } = submissionErrors(form, input)
  if (Object.keys(errors).length) throw new SubmissionError(errors, missing)
  return deps.repo.transaction((tx) => submit(tx, deps.files, form, input))
}

function submit(
  tx: RepoTransaction,
  files: Pick<FilePipeline, 'releaseHeld'> | undefined,
  form: InitiativeForm,
  input: InitiativeSubmission,
): Promise<Stored<ItemRow>> {
  return inTransaction(write(tx, files, form, input))
}

async function write(
  tx: RepoTransaction,
  pipeline: Pick<FilePipeline, 'releaseHeld'> | undefined,
  form: InitiativeForm,
  input: InitiativeSubmission,
): Promise<Stored<ItemRow>> {
  const description = isEmptyValue(input.description) ? null : input.description!
  const item = await createItem(tx, {
    type: 'initiative',
    title: input.title,
    statusId: form.form.defaultStatusId,
    shares: form.shares.map((s) => ({ groupId: s.groupId, access: s.access })),
    values: { description, color: null, initiativeFormId: form.form.id },
  })

  // The asked values as given (an empty one stays empty: no default instead), the presets as the form sets them – as
  // plain copies: the page holds both in Vue's state, whose proxies (a multiselect's list) IndexedDB can't store.
  const values = new Map<string, unknown>()
  for (const { row, field } of form.fields) {
    const value = row.mode === 'preset' ? row.presetValue : input.values?.[field.id]
    values.set(field.id, isEmptyValue(value) ? null : plainJson(value))
  }
  await setUpItem(tx, item, await loadCatalogue(tx.db), {
    formSectionIds: form.fields.map((f) => f.section.id),
    carried: { sectionIds: [], values },
  })

  // The user's own person, whose row the device may not hold yet (it keeps the persons its data names).
  const role = roleNamed((await loadRoles(tx.db)).values(), SUBMITTER_ROLE)
  const person = input.personId ? ((await tx.db.synced('persons').get(input.personId)) as PersonRow | undefined) : null
  if (role && input.personId && !person?.deleted) await assignPerson(tx, item.id, input.personId, role.name, role.id)

  const held = heldFor(form, input, description, values)
  if (pipeline && held.length) {
    for (const [sectionId, list] of groupBySection(held))
      await inTransaction(pipeline.releaseHeld(tx, { itemId: item.id, sectionId }, list))
  }
  return item
}

/**
 * The held files the initiative gets, each with the section it belongs to: attachments (the form allows them – checked
 * before), an image the description shows (the item's), an image a Markdown field's value shows (with the field's
 * section, docs/14 §2.6). An image no text shows is left behind.
 */
function heldFor(
  form: InitiativeForm,
  input: InitiativeSubmission,
  description: string | null,
  values: ReadonlyMap<string, unknown>,
): { file: HeldFile; sectionId: string | null }[] {
  const inDescription = fileIdsIn(description)
  const sectionOf = new Map<string, string>()
  for (const { field, section } of form.fields) {
    if (field.type !== 'markdown') continue
    const text = values.get(field.id)
    for (const id of fileIdsIn(typeof text === 'string' ? text : null))
      if (!sectionOf.has(id)) sectionOf.set(id, section.id)
  }
  return (input.files ?? []).flatMap((file): { file: HeldFile; sectionId: string | null }[] => {
    if (file.purpose !== 'embedded') return form.form.allowFiles ? [{ file, sectionId: null }] : []
    if (inDescription.has(file.id)) return [{ file, sectionId: null }]
    const sectionId = sectionOf.get(file.id)
    return sectionId ? [{ file, sectionId }] : []
  })
}

function groupBySection(held: readonly { file: HeldFile; sectionId: string | null }[]) {
  const groups = new Map<string | null, HeldFile[]>()
  for (const { file, sectionId } of held) {
    const list = groups.get(sectionId)
    if (list) list.push(file)
    else groups.set(sectionId, [file])
  }
  return groups
}

// --- drafts (doc 20 §6.3) -------------------------------------------------------------------------------------------

/**
 * A submission's draft (the draft store's text, as JSON), crash-safe on this device, per form: the title, the
 * description, the asked fields' values by field id and the files held for it (`files.heldSink` under the draft's key).
 * `refused`: the server's answer when a submission was refused – the draft is what is left of it.
 */
export interface InitiativeDraft {
  /** Chosen when writing starts (a refused submission's: the initiative's id). */
  id: string
  formId: string
  title: string
  /** Markdown. */
  description: string
  values: Record<string, unknown>
  files: HeldFile[]
  refused?: string | null
}

const draftPrefix = 'new:initiatives:'

/** A submission's draft key: `new:initiatives:<form>:<draft>` – kept (and swept after 30 days) without a row. */
export function initiativeDraftKey(formId: string, draftId: string): string {
  return `${draftPrefix}${formId}:${draftId}`
}

export function parseInitiativeDraft(text: string | null | undefined): InitiativeDraft | null {
  try {
    const draft = JSON.parse(text ?? '') as InitiativeDraft
    return draft && typeof draft.id === 'string' && typeof draft.formId === 'string'
      ? {
          ...draft,
          title: typeof draft.title === 'string' ? draft.title : '',
          description: typeof draft.description === 'string' ? draft.description : '',
          values: draft.values && typeof draft.values === 'object' ? draft.values : {},
          files: Array.isArray(draft.files) ? draft.files : [],
        }
      : null
  } catch {
    return null
  }
}

/** The drafts of submissions with a form on this device, newest first. */
export async function initiativeDrafts(
  db: PgpmDb,
  formId: string,
): Promise<{ key: string; savedAt: string; draft: InitiativeDraft }[]> {
  const rows = await db.drafts.where('key').startsWith(`${draftPrefix}${formId}:`).toArray()
  return rows
    .map((r) => ({ key: r.key, savedAt: r.savedAt, draft: parseInitiativeDraft(r.text) }))
    .filter((d): d is { key: string; savedAt: string; draft: InitiativeDraft } => d.draft !== null)
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
}

/** An outbox entry submitting an initiative: the item's insert. */
export function submitsInitiative(entry: Pick<OutboxEntry, 'table' | 'op' | 'row'>): boolean {
  return (
    entry.table === 'items' && entry.op === 'insert' && (entry.row as Partial<ItemRow> | null)?.type === 'initiative'
  )
}

/**
 * An initiative the server refused at the push (doc 20 §6.3: the daily limit, its form archived or no longer available
 * meanwhile), inside the results' transaction, before its local tree goes: what was submitted becomes a draft of its
 * form again, with the answer – the title, the description, the values of its fields as the device has them – and its
 * files, about to go with it, are held for that draft. Answers what puts their bytes back once the tree went (nothing
 * for any other entry).
 */
export async function keepRefusedInitiative(
  db: PgpmDb,
  entry: OutboxEntry,
  message: string,
): Promise<() => Promise<void>> {
  const row = (entry.row ?? {}) as Partial<ItemRow>
  if (!submitsInitiative(entry) || typeof row.initiativeFormId !== 'string') return async () => undefined
  const values = (
    (await db.synced('field_values').where('itemId').equals(entry.id).toArray()) as unknown as (FieldValueRow &
      StoredRow)[]
  ).filter((v) => v.deleted !== true && !isEmptyValue(v.value))
  const files = (
    (await db.synced('files').where('itemId').equals(entry.id).toArray()) as unknown as (FileRow & StoredRow)[]
  ).filter((f) => f.deleted !== true)
  const blobs = (await db.blobs.bulkGet(files.map((f) => f.id))).filter((b) => !!b)
  const key = initiativeDraftKey(row.initiativeFormId, entry.id)
  const draft: InitiativeDraft = {
    id: entry.id,
    formId: row.initiativeFormId,
    title: row.title ?? '',
    description: row.description ?? '',
    values: Object.fromEntries(values.map((v) => [v.fieldId, v.value])),
    files: files
      .filter((f) => blobs.some((b) => b!.id === f.id))
      .map((f) => ({
        id: f.id,
        fileName: f.fileName,
        contentType: f.contentType,
        sizeBytes: f.sizeBytes,
        sha256: f.sha256,
        width: f.width,
        height: f.height,
        thumbnail: f.thumbnail,
        purpose: f.purpose,
      })),
    refused: message,
  }
  await db.drafts.put({ key, revision: null, text: JSON.stringify(draft), savedAt: new Date().toISOString() })
  // The bytes go with the initiative's tree: put back afterwards, held for the draft.
  return async () => {
    for (const blob of blobs) await db.blobs.put({ ...blob!, held: key, uploaded: false, nextChunk: 0, error: null })
  }
}
