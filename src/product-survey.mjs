// The product survey: its questions, and the rules both the Console view and
// /api/survey use to check answers. Answers are stored under SURVEY.id, so
// start a new id when a question or option changes meaning.

// People can type their own answer when they pick this one. It is stored as
// `<question id>_other`.
const other = { id: 'other', label: 'Something else' };
export const OTHER_MAX = 200;

export const SURVEY = Object.freeze({
  id: 'next-2027-01',
  title: 'Help us decide what to build next',
  intro: 'We would rather ask the people who use Malibu than guess. Four questions, under a minute.',
  questions: [
    {
      id: 'uses', type: 'multi', max: 8, label: 'What do you use Malibu for?', hint: 'Pick all that apply.',
      options: [
        { id: 'coding', label: 'Coding with an agent or editor' },
        { id: 'own_app', label: 'Building my own app or product' },
        { id: 'own_customers', label: 'Offering AI models to my own customers' },
        { id: 'automation', label: 'Scripts and automation' },
        { id: 'chat', label: 'Chat and writing' },
        { id: 'media', label: 'Images and video' },
        { id: 'research', label: 'Research or study' },
        other,
        { id: 'not_yet', label: 'I have not used it yet', alone: true },
      ],
    },
    {
      id: 'blockers', type: 'multi', max: 2, label: 'What stops you from using Malibu more?', hint: 'Pick up to 2.',
      options: [
        { id: 'price', label: 'Price' },
        { id: 'speed', label: 'Replies are too slow' },
        { id: 'waiting', label: 'Waiting or busy errors at peak times' },
        { id: 'reliability', label: 'Errors or downtime' },
        { id: 'quality', label: 'Output quality' },
        { id: 'missing_model', label: 'A model I need is missing' },
        { id: 'setup', label: 'Setup or docs' },
        { id: 'payment', label: 'Payment options' },
        { id: 'privacy', label: 'Privacy or data handling' },
        other,
        { id: 'nothing', label: 'Nothing, it does what I need', alone: true },
      ],
    },
    {
      id: 'next', type: 'multi', max: 2, label: 'What should we build next?', hint: 'Pick up to 2.',
      options: [
        { id: 'voice', label: 'Speech to text and text to speech' },
        { id: 'embeddings', label: 'Embeddings and reranking' },
        { id: 'music', label: 'Music and sound effects' },
        { id: 'uncensored', label: 'More uncensored models' },
        { id: 'custom', label: 'Running your own fine-tuned model' },
        { id: 'batch', label: 'Cheaper batch jobs that can wait hours' },
        other,
        { id: 'none', label: 'None of these', alone: true },
      ],
    },
    {
      id: 'comment', type: 'text', optional: true, max: 1000, label: 'Anything else?',
      hint: 'Optional. A model, a feature, something that annoys you. Please leave out keys and private prompts.',
    },
  ],
});

// Every survey that may still hold answers. Deleting an account clears all of
// them, so add a new id here and keep the old ones until their answers have expired.
export const SURVEY_IDS = ['next-2027-01'];

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => (isObject(o) && Object.hasOwn(o, k) ? o[k] : undefined);

/** Adds or removes one option, keeping to `max` and to options that stand alone. */
export function togglePick(options, max, picked, id) {
  const now = Array.isArray(picked) ? picked : [];
  if (now.includes(id)) return now.filter((x) => x !== id);
  if (options.find((o) => o.id === id)?.alone) return [id];
  const rest = now.filter((x) => !options.find((o) => o.id === x)?.alone);
  return rest.length >= max ? now : [...rest, id];
}

function validPicks(options, max, v) {
  return Array.isArray(v) && v.length >= 1 && v.length <= max && new Set(v).size === v.length
    && v.every((id) => options.some((o) => o.id === id))
    && (v.length === 1 || !v.some((id) => options.find((o) => o.id === id).alone));
}

/** Drops control, zero-width and text-direction characters, then trims to `max`. */
export function cleanText(raw, max) {
  const s = String(raw ?? '').replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u061C\u200B-\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/g, '').trim();
  return Array.from(s).slice(0, max).join('');
}

/** The cleaned answer to one question, or undefined when it is missing or invalid. */
export function readAnswer(question, answers) {
  const v = own(answers, question.id);
  if (question.type === 'multi') return validPicks(question.options, question.max, v) ? [...v] : undefined;
  return typeof v === 'string' ? cleanText(v, question.max) || undefined : undefined;
}

export function isAnswered(question, answers) {
  return Boolean(question.optional) || readAnswer(question, answers) !== undefined;
}

/** Checks a whole submission. Anything that is not a question is dropped. */
export function readSubmission(answers) {
  const clean = {};
  for (const q of SURVEY.questions) {
    const v = readAnswer(q, answers);
    if (v !== undefined) clean[q.id] = v;
    else if (!q.optional) return { ok: false, question: q.id };
    const typed = own(answers, `${q.id}_other`);
    if (q.type === 'multi' && v.includes('other') && typeof typed === 'string') {
      const text = cleanText(typed, OTHER_MAX);
      if (text) clean[`${q.id}_other`] = text;
    }
  }
  return { ok: true, answers: clean };
}
