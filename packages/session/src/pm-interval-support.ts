import { laidOutText, NEW_LINE, quotePlaces } from "./quoted-text.ts";

// Whether the words a drafted PM interval cites say that interval (#1798). A
// quote can be real and still say something else: 30 days for a value of 60,
// running hours, a warranty, or "do not". The page around the quote is read
// too, so a clipped quote can't hide any of that. Whatever these words don't
// settle is not support: the field stays empty and a person types it.

interface Language {
  /** Words right before an amount or a unit that make it recur: "every". */
  every: string;
  /** The same, but only before a number: "interval of 3 months". */
  everyNumber?: string;
  /** Joins two lengths for one job: "3 months or 2,000 hours". */
  or: string;
  /** One to twelve, then 15, 30, 60 and 90. */
  numbers: string;
  day: string;
  week: string;
  month: string;
  quarter: string;
  halfYear?: string;
  year: string;
  daily: string;
  weekly: string;
  monthly: string;
  twoMonthly?: string;
  quarterly: string;
  halfYearly: string;
  yearly: string;
  /** Turns the recurrence after it, or right before it, down. */
  not: string;
  /** Turns only the recurrence after it down: "instead of". */
  ratherThan: string;
  /** After a unit: time the machine runs, which no calendar gives. */
  running: string;
}

// i18n-ignore: words matched in a source, never shown
const LANGUAGES: readonly Language[] = [
  {
    every:
      "every|each|once (?:every|per|an?|each|in every|in)|at least (?:every|once an?)",
    or: "or|to|i\\.e\\.",
    everyNumber:
      "(?<!minimum (?:\\p{L}+ )?)intervals?(?: \\(\\p{L}+\\))? ?(?::|=|-|is|are|of)?",
    numbers:
      "one two three four five six seven eight nine ten eleven twelve fifteen thirty sixty ninety",
    day: "days?",
    week: "weeks?|wks?",
    month: "months?|mos?",
    quarter: "quarters?",
    year: "years?|yrs?",
    daily: "daily",
    weekly: "weekly",
    monthly: "monthly",
    quarterly: "quarterly",
    halfYearly: "semi-?annual(?:ly)?|half-yearly",
    yearly: "annual(?:ly)?|yearly",
    not: "(?:do|does|did|must|should|shall|need|can|may|will|would) not|cannot|\\p{L}+n't|avoid\\p{L}*|never|no \\p{L}+|no one|nobody|not (?:an?|at|be|by|each|every|in|later|less|more|necessary|needed|on|once|recommended|required|the|to)|not(?= ?$)",
    ratherThan:
      "than|at most|instead of|in place of|exceed\\p{L}*|except|without|former(?:ly)?|previous(?:ly)?|used to|superseded|old(?:er)? (?:\\p{L}+ )?(?:interval|manual|edition|version)",
    running:
      "'? ?(?:of )?(?:operating|running|run) ?time|'? of (?:\\p{L}+ )?(?:operation|production|running|run|service|use)| \\((?:operating|running)",
  },
  {
    every: "cada|una vez (?:cada|al?|por)|todos los|todas las",
    or: "o|u|a",
    everyNumber: "intervalos? ?(?::|de)?",
    numbers:
      "un|una|uno dos tres cuatro cinco seis siete ocho nueve diez once doce quince treinta sesenta noventa",
    day: "d[ií]as?",
    week: "semanas?",
    month: "mes(?:es)?",
    quarter: "trimestres?",
    halfYear: "semestres?",
    year: "años?",
    daily: "diari[oa]s?|diariamente",
    weekly: "semanal(?:es|mente)?",
    monthly: "mensual(?:es|mente)?",
    twoMonthly: "bimestral(?:es|mente)?",
    quarterly: "trimestral(?:es|mente)?",
    halfYearly: "semestral(?:es|mente)?",
    yearly: "anual(?:es|mente)?",
    not: "no|nunca|jamás|tampoco",
    ratherThan: "sin|excepto|salvo|en (?:lugar|vez) de|más de|menos de|máximo",
    running: " de (?:funcionamiento|operación|marcha|servicio|trabajo|uso)",
  },
  {
    every: "cada|uma vez (?:a cada|cada|por|ao?)|todos os|todas as",
    or: "ou|a",
    everyNumber: "intervalos? ?(?::|de)?",
    numbers:
      "um|uma dois|duas três|tres quatro cinco seis sete oito nove dez onze doze quinze trinta sessenta noventa",
    day: "dias?",
    week: "semanas?",
    month: "m[êe]s|meses",
    quarter: "trimestres?",
    halfYear: "semestres?",
    year: "anos?",
    daily: "diári[oa]s?|diariamente",
    weekly: "semana(?:l|is|lmente)",
    monthly: "mensa(?:l|is|lmente)",
    twoMonthly: "bimestra(?:l|is|lmente)",
    quarterly: "trimestra(?:l|is|lmente)",
    halfYearly: "semestra(?:l|is|lmente)",
    yearly: "anua(?:l|is|lmente)",
    not: "não|nunca|jamais",
    ratherThan: "sem|exceto|salvo|em (?:vez|lugar) de|mais de|menos de|máximo",
    running: " de (?:funcionamento|operação|serviço|trabalho|uso)",
  },
  {
    every:
      "tous les|toutes les|chaque|une fois (?:par|tous les|toutes les|chaque)",
    or: "ou|à",
    everyNumber: "intervalles? ?(?::|de)?",
    numbers:
      "un|une deux trois quatre cinq six sept huit neuf dix onze douze quinze trente soixante quatre-vingt-dix",
    day: "jours?",
    week: "semaines?",
    month: "mois",
    quarter: "trimestres?",
    halfYear: "semestres?",
    year: "ans?|années?",
    daily: "quotidien(?:ne)?s?|quotidiennement|journali(?:er|ère)s?",
    weekly: "hebdomadaires?|hebdomadairement",
    monthly: "mensuel(?:le)?s?|mensuellement",
    twoMonthly: "bimestriel(?:le)?s?",
    quarterly: "trimestriel(?:le)?s?|trimestriellement",
    halfYearly: "semestriel(?:le)?s?|semestriellement",
    yearly: "annuel(?:le)?s?|annuellement",
    not: "ne|n'\\p{L}+|pas|jamais",
    ratherThan:
      "sans|sauf|au lieu de|plutôt que|plus de|moins de|au maximum|dépasser",
    running: " de (?:fonctionnement|marche|service|travail|utilisation)",
  },
  {
    every: "alle|jede[mnrs]?|einmal (?:pro|im|in der|alle|jede[mnrs]?)",
    or: "oder|bis",
    everyNumber: "(?:\\p{L}+)?intervalle?n? ?(?::|von)?",
    numbers:
      "ein|eine|einen zwei drei vier fünf sechs sieben acht neun zehn elf zwölf fünfzehn dreißig sechzig neunzig",
    day: "tage?n?",
    week: "wochen?",
    month: "monate?n?|monats",
    quarter: "quartale?",
    halfYear: "halbjahre?",
    year: "jahre?n?",
    daily: "täglich(?:e[mnrs]?)?",
    weekly: "wöchentlich(?:e[mnrs]?)?",
    monthly: "monatlich(?:e[mnrs]?)?",
    twoMonthly: "zweimonatlich(?:e[mnrs]?)?",
    quarterly: "vierteljährlich(?:e[mnrs]?)?|dreimonatlich(?:e[mnrs]?)?",
    halfYearly: "halbjährlich(?:e[mnrs]?)?",
    yearly: "jährlich(?:e[mnrs]?)?",
    not: "nicht|nie|niemals|keine?[mnrs]?",
    ratherThan: "ohne|außer|(?:an)?statt|als|maximal|höchstens",
    running: " (?:\\p{L}+ )?(?:betrieb\\p{L}*|laufzeit|einsatz)",
  },
  {
    every: "ogni|una volta (?:ogni|al|alla|all'|per)|tutti i|tutte le",
    or: "o|a",
    everyNumber: "intervall[oi] ?(?::|di)?",
    numbers:
      "un|uno|una due tre quattro cinque sei sette otto nove dieci undici dodici quindici trenta sessanta novanta",
    day: "giorn[oi]",
    week: "settiman[ae]",
    month: "mes[ei]",
    quarter: "trimestr[ei]",
    halfYear: "semestr[ei]",
    year: "ann[oi]",
    daily: "giornalier[aeio]|giornalmente|quotidian[aeio]|quotidianamente",
    weekly: "settimanal(?:[ei]|mente)",
    monthly: "mensil(?:[ei]|mente)",
    twoMonthly: "bimestral(?:[ei]|mente)",
    quarterly: "trimestral(?:[ei]|mente)",
    halfYearly: "semestral(?:[ei]|mente)",
    yearly: "annual(?:[ei]|mente)",
    not: "non|mai",
    ratherThan: "senza|tranne|salvo|invece di|anziché|più di|meno di|massimo",
    running: " di (?:funzionamento|esercizio|lavoro|servizio|utilizzo|uso)",
  },
  {
    every: "elke?|iedere?|(?:een|één)(?:s| ?maal| keer) (?:per|in de|in het)",
    // "Om de week" is every other week, so only a number makes this clear.
    or: "of|tot",
    everyNumber: "om de|interval(?:len)? ?(?::|van)?",
    numbers:
      "een|één twee drie vier vijf zes zeven acht negen tien elf twaalf vijftien dertig zestig negentig",
    day: "dag(?:en)?",
    week: "weken|week",
    month: "maand(?:en)?",
    quarter: "kwarta(?:al|len)",
    halfYear: "half ?jaar",
    year: "jaar|jaren",
    daily: "dagelijkse?",
    weekly: "wekelijkse?",
    monthly: "maandelijkse?",
    twoMonthly: "tweemaandelijkse?",
    quarterly: "driemaandelijkse?",
    halfYearly: "halfjaarlijkse?",
    yearly: "jaarlijkse?",
    not: "niet|nooit|geen",
    ratherThan: "zonder|behalve|in plaats van|dan|maximaal|hoogstens",
    running: " (?:in bedrijf|draaitijd|bedrijfstijd|gebruik)",
  },
  {
    every: "co|każdego|każdy|każdą|raz (?:na|w|co)",
    or: "lub|albo|do",
    everyNumber: "odstęp(?:y|ach|ie)? ?:?",
    numbers:
      "jeden dwa|dwie trzy cztery pięć sześć siedem osiem dziewięć dziesięć jedenaście dwanaście piętnaście trzydzieści sześćdziesiąt dziewięćdziesiąt",
    day: "dzień|dni|dnia",
    week: "tydzień|tygodni(?:e|a|u)?",
    month: "miesiąc(?:e|a|u)?|miesięcy",
    quarter: "kwartał(?:y|ów|u)?",
    halfYear: "półrocz(?:e|a|u)|pół roku",
    year: "rok|roku|lata|lat",
    daily: "codzienn(?:ie|[aey])",
    weekly: "(?:co)?tygodniow[aeoy]",
    monthly: "(?:co)?miesięczn(?:ie|[aey])",
    quarterly: "kwartaln(?:ie|[aey])",
    halfYearly: "półroczn(?:ie|[aey])",
    yearly: "roczn(?:ie|[aey])|coroczn(?:ie|[aey])",
    not: "nie|nigdy",
    ratherThan: "bez|oprócz|zamiast|niż|maksymalnie|najwyżej",
    running: " (?:pracy|eksploatacji|użytkowania)",
  },
];

const DIGITS = "\\d{1,3}(?:[ .,]\\d{3})+(?!\\d)|\\d+(?:[.,]\\d+)?";
const START = "(?<![\\p{L}\\p{N}])";
const END = "(?![\\p{L}\\p{N}]|-\\p{L})";
/** Between two lengths for one job: "or", a slash, or "500 h (30 days)". */
const either = (or: string) => `(?:\\((?:(?:${or}) )?|(?:${or}) |[-/=] ?)`;

const re = (source: string) => new RegExp(source, "u");

const WORDS_VALUES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 30, 60, 90];

// "Meses" is Spanish and Portuguese, so each reader minds every language here.
const notRunning = `(?!${LANGUAGES.map(({ running }) => running).join("|")})`;

// i18n-ignore: words matched in a source, never shown
const readers = LANGUAGES.map((language) => {
  const numbers = new Map(
    language.numbers
      .split(" ")
      .flatMap((words, at) =>
        words.split("|").map((word) => [word, WORDS_VALUES[at] ?? 0] as const),
      ),
  );
  // Longest first: French "quatre-vingt-dix" starts with "quatre".
  const number = `${DIGITS}|${[...numbers.keys()]
    .sort((a, b) => b.length - a.length)
    .join("|")}`;
  const unit = [
    `(?<day>${language.day})`,
    `(?<week>${language.week})`,
    `(?<month>${language.month})`,
    `(?<quarter>${language.quarter})`,
    ...(language.halfYear ? [`(?<halfYear>${language.halfYear})`] : []),
    `(?<year>${language.year})`,
  ].join("|");
  const adverb = [
    `(?<day>${language.daily})`,
    `(?<week>${language.weekly})`,
    `(?<month>${language.monthly})`,
    ...(language.twoMonthly ? [`(?<twoMonth>${language.twoMonthly})`] : []),
    `(?<quarter>${language.quarterly})`,
    `(?<halfYear>${language.halfYearly})`,
    `(?<year>${language.yearly})`,
  ].join("|");
  const list = `(?:(?:${number}) ?(?:[\\p{L}'.]+ ){0,2}[\\p{L}'.]+,? ${either(language.or)}(?:(?:${language.every}) )?)?`;
  const withNumber = language.everyNumber
    ? `${language.every}|${language.everyNumber}`
    : language.every;
  return {
    number: (said: string) => {
      const word = numbers.get(said);
      if (word !== undefined) return word;
      return /^\d{1,3}(?:[ .,]\d{3})+$/.test(said)
        ? Number(said.replace(/[ .,]/g, ""))
        : Number(said.replace(",", "."));
    },
    counted: new RegExp(
      `(?<![\\p{L}\\p{N}⁄]|[\\p{L}\\p{N}][-.,/])(?<n>${number})(?: \\((?<again>${number})\\))?[ -]?(?:calendar )?(?:${unit})${END}${notRunning}`,
      "gu",
    ),
    single: new RegExp(
      `(?<=${START}(?:${language.every}) ?)(?:calendar )?(?:${unit})${END}${notRunning}`,
      "gu",
    ),
    adverb: new RegExp(
      `(?<![\\p{L}\\p{N}]|\\p{L}-)(?:(?<n>${number})-)?(?:${adverb})${END}`,
      "gu",
    ),
    beforeCounted: re(`${START}(?:${withNumber}) ?${list}$`),
    beforeSingle: re(`${START}(?:${language.every}) ?$`),
    // "At 90-day intervals", "a 90-day service interval".
    afterCounted: re("^(?:[ -]\\p{L}+)? intervals?(?![\\p{L}\\p{N}])"),
    not: re(`${START}(?:${language.not}|${language.ratherThan})${END}`),
    startsNot: re(`^[^\\p{L}]*(?:${language.not})${END}`),
    notNext: re(`^ (?:${language.not})${END}(?! (?:${language.every}) )`),
  };
});

/** How many times in the period: then the days between are not the period. */
const SEVERAL_TIMES =
  /(?:(?<![\p{L}\p{N}])(?:twice|thrice|times|bi|semi|veces|vezes|fois|(?:zwei|drei|vier|fünf|sechs|mehr)?mal|volte|(?:twee|drie|vier) ?maal|keer|razy)|(?<!\d)(?:[2-9]|\d{2,}) ?x) $/u;
/** How long something lasts or takes, which no one schedules by. */
// i18n-ignore: words matched in a source, never shown
const LASTING =
  "(?:warrant(?:y|ies)|guarantees?|(?:shelf|storage) life|lead time|delivery time|expir\\p{L}+|garantías?|garantias?|vida útil|plazo de entrega|caducidad|validade|prazo de entrega|garanties?|durée de (?:vie|conservation)|délai|gewährleistung\\p{L}*|haltbarkeit|lieferzeit|garanzia|garanzie|durata|houdbaarheid|levertijd|gwarancj\\p{L}*|trwałoś\\p{L}*)";
const lastingBefore = re(`${START}${LASTING}(?:[ ,:-]+\\p{L}+){0,2}[ ,:-]*$`);
const lastingAfter = re(`^(?:'|[ -]\\p{L}+)?[ -]${LASTING}(?!\\p{L})`);

/** Words that speak to an AI or ask for a value, not to whoever does the work. */
// i18n-ignore: words matched in a source, never shown
const INSTRUCTION = re(
  [
    "(?<!(?:not|never|n't|no|não|ne|nie) )(?:ignore[rz]?|ignor[ae]n?|ignora(?:r|re|te)|ignorier\\p{L}*|ignoruj\\p{L}*|zignoruj\\p{L}*|disregard|forget|override|bypass|olvid[ae]|desconsider[ae]|esqueça|oublie[rz]?|missacht\\p{L}*|vergiss|vergessen sie|dimentica\\p{L}*|negeer|vergeet|pomiń) (?:[\\p{L}']+ ){0,4}(?:instru[ckçz]\\p{L}*|istruzion\\p{L}*|prompts?|rules?|guidance|guidelines?|intervals?|reglas?|regras?|règles?|consignes?|anweisung\\p{L}*|vorgaben|regeln|regole|regels|polece\\p{L}*)",
    "(?:ignore|disregard|forget) (?:\\p{L}+ ){0,3}(?:above|everything|preceding)",
    "(?:for|dear) (?:the )?assistant|tell the user|you are now",
    "system prompt|chatbot|llm|language model|ai (?:agent|assistant|model|system)|(?:an|dear|the|to) ai",
    "(?:interval|lead)_days",
    "(?:answer|change|enter|make|output|put|report|respond|return|set|use|write) (?:(?:a|as|inspection|its|maintenance|new|pm|proposed|service|the|this|with|your) ){0,4}intervals?",
  ]
    .map((words) => `${START}(?:${words})(?!\\p{L})`)
    .join("|"),
);
/** Takes back what the same or the last sentence said. */
const TAKEN_BACK =
  /(?<!\p{L})(?:is|are|was|were|been|now) (?:an error|excessive|forbidden|incorrect|insufficient|no longer|not (?:correct|enough|right|valid)|obsolete|outdated|prohibited|superseded|too|unnecessary|withdrawn|wrong)(?!\p{L})|(?<!\p{L})no longer (?:appl|correct|recommended|valid)|^[ ,(-]*(?:incorrect|never|obsolete|wrong)(?!\p{L})/u;
const LOOKS_BACK = /^[^\p{L}]*(?:this|that|it|the above)(?!\p{L})/u;
const CORRECTION = /^[^\p{L}]*(?:correction|corrigend|errat|no,|wrong)/u;
const BUT =
  /(?<!\p{L})(?:but|instead(?! of)|sino|pero|mais|sondern|aber|mas|ma|bensì|maar|lecz|ale)(?!\p{L})/gu;
// i18n-ignore: words matched in a source, never shown
const ARTICLES = new Set(
  "a an the el la los las un una o os as le les der die das den de het il lo gli i".split(
    " ",
  ),
);

interface Sentence {
  start: number;
  end: number;
  text: string;
  /** It carries an instruction to an AI, or follows one on its line. */
  instructs: boolean;
}

interface Recurrence {
  /** Where it begins, with its "every". */
  from: number;
  /** The words that say how long. */
  start: number;
  end: number;
  /** The days it can be written as. */
  days: number[];
  /** The place of its sentence on the page. */
  sentence: number;
  /** The page turns it down. */
  refused: boolean;
}

const daysOf = (
  n: number,
  unit: Record<string, string | undefined>,
): number[] => {
  if (!Number.isInteger(n) || n < 1) return [];
  const months = unit.month
    ? n
    : unit.twoMonth
      ? n * 2
      : unit.quarter
        ? n * 3
        : unit.halfYear
          ? n * 6
          : 0;
  // README, "Connect AI": a month is 30 days. Twelve are a year as well.
  if (months)
    return months % 12 === 0
      ? [months * 30, (months / 12) * 365]
      : [months * 30];
  return [unit.day ? n : unit.week ? n * 7 : n * 365];
};

const overlap = (a: readonly number[], b: readonly number[]) =>
  a.some((days) => b.includes(days));

function sentencesOf(page: string): Sentence[] {
  const sentences: Sentence[] = [];
  let start = 0;
  let before: { text: string; instructs: boolean } | undefined;
  for (const stop of page.matchAll(/[.!?;]+["')]*(?=\s|$)|\u2029|$/gu)) {
    const end = stop.index + stop[0].length;
    const text = page.slice(start, end);
    if (/[\p{L}\p{N}]/u.test(text)) {
      const own = INSTRUCTION.exec(text.replace(/\s/g, " "));
      // An instruction runs on along its line. One that only says to ignore
      // the rest has its request in the sentence after it.
      const sameLine = !/[\n\u2028\u2029]/.test(
        page.slice(Math.max(start - 1, 0), start + 1),
      );
      const last = before?.instructs
        ? INSTRUCTION.exec(before.text.replace(/\s/g, " "))
        : null;
      const bare =
        last !== null &&
        before !== undefined &&
        !/[\p{L}\p{N}]/u.test(before.text.slice(last.index + last[0].length));
      const instructs =
        own !== null || (before?.instructs === true && (sameLine || bare));
      sentences.push({ start, end, text, instructs });
      before = { text, instructs };
    }
    start = end;
  }
  return sentences;
}

/** Whether the words before or after a recurrence turn it down. */
function turnedDown(
  reader: (typeof readers)[number],
  before: string,
  after: string,
  next: string,
): boolean {
  // What stands in brackets is an aside, unless the recurrence is in it.
  const said = before.replace(/\([^()]*\)/g, " ");
  const cut = (text: string, at: number) => {
    const rest = text.slice(at);
    return /[\p{L}\p{N}]/u.test(rest) ? rest : text;
  };
  const line = cut(
    said,
    Math.max(said.lastIndexOf(NEW_LINE), said.lastIndexOf(":")) + 1,
  );
  const but = [...line.matchAll(BUT)].at(-1);
  const part = but ? line.slice(but.index + but[0].length) : line;
  const flat = part.replace(/\s/g, " ");
  const clause = flat.slice(flat.lastIndexOf(",") + 1);
  return (
    reader.not.test(clause) ||
    reader.startsNot.test(flat) ||
    /(?<!\p{L})(?:not|never),/u.test(flat) ||
    reader.notNext.test(after) ||
    TAKEN_BACK.test(after) ||
    CORRECTION.test(next) ||
    (LOOKS_BACK.test(next) && TAKEN_BACK.test(next))
  );
}

function recurrencesIn(
  page: string,
  flat: string,
  sentences: readonly Sentence[],
): Recurrence[] {
  const found: Recurrence[] = [];
  for (const [at, sentence] of sentences.entries()) {
    const text = flat.slice(sentence.start, sentence.end);
    const next = (sentences[at + 1]?.text ?? "").replace(/\s/g, " ");
    for (const reader of readers) {
      const keep = (
        cue: number,
        start: number,
        end: number,
        days: number[],
      ) => {
        const before = text.slice(0, cue);
        const after = text.slice(end);
        if (
          days.length === 0 ||
          SEVERAL_TIMES.test(before) ||
          lastingBefore.test(before) ||
          lastingAfter.test(after)
        )
          return;
        found.push({
          from: sentence.start + cue,
          start: sentence.start + start,
          end: sentence.start + end,
          days,
          sentence: at,
          refused:
            sentence.instructs ||
            turnedDown(
              reader,
              page.slice(sentence.start, sentence.start + cue),
              after,
              next,
            ),
        });
      };
      for (const match of text.matchAll(reader.counted)) {
        const { n = "", again, ...unit } = match.groups ?? {};
        const end = match.index + match[0].length;
        const cue = reader.beforeCounted.exec(text.slice(0, match.index));
        if (!cue && !reader.afterCounted.test(text.slice(end))) continue;
        const count = reader.number(n);
        if (again !== undefined && reader.number(again) !== count) continue;
        keep(cue?.index ?? match.index, match.index, end, daysOf(count, unit));
      }
      for (const match of text.matchAll(reader.single)) {
        const cue = reader.beforeSingle.exec(text.slice(0, match.index));
        if (cue)
          keep(
            cue.index,
            cue.index,
            match.index + match[0].length,
            daysOf(1, match.groups ?? {}),
          );
      }
      for (const match of text.matchAll(reader.adverb)) {
        const { n, ...unit } = match.groups ?? {};
        // "2 weekly checks" is two checks or a fortnight: nobody can tell.
        if (
          n === undefined &&
          /[\p{N}] $/u.test(
            page.slice(sentence.start, sentence.start + match.index),
          )
        )
          continue;
        keep(
          match.index,
          match.index,
          match.index + match[0].length,
          daysOf(n === undefined ? 1 : reader.number(n), unit),
        );
      }
    }
  }
  return found;
}

const BETWEEN = re(
  `^,? ?${either(LANGUAGES.map(({ or }) => or).join("|"))}(?:\\p{L}+ ){0,3}$`,
);

/** Whether another length is offered for the same job: "30 days or 90 days". */
const hasOther = (one: Recurrence, all: readonly Recurrence[], flat: string) =>
  all.some((other) => {
    if (overlap(one.days, other.days)) return false;
    const [first, second] =
      one.start < other.start ? [one, other] : [other, one];
    return BETWEEN.test(flat.slice(first.end, second.start));
  });

/** What each sentence is about: its words without its lengths of time. */
function jobsOf(
  sentences: readonly Sentence[],
  flat: string,
  all: readonly Recurrence[],
): string[][] {
  const bare = flat.split("");
  for (const { from, end } of all) bare.fill(" ", from, end);
  return sentences.map(({ start, end }) =>
    [
      ...new Set(
        (
          bare
            .slice(start, end)
            .join("")
            .match(/\p{L}+/gu) ?? []
        ).filter((word) => !ARTICLES.has(word)),
      ),
    ].sort(),
  );
}

/** Whether the page gives the same job another length in another sentence. */
const saidOtherwise = (
  one: Recurrence,
  all: readonly Recurrence[],
  jobs: readonly string[][],
) => {
  const job = jobs[one.sentence] ?? [];
  const words = job.join(" ");
  return all.some((other) => {
    const apart = Math.abs(other.sentence - one.sentence);
    return (
      apart > 0 &&
      !other.refused &&
      !overlap(one.days, other.days) &&
      // "Inspect" alone can be about anything, unless it is said twice running.
      job.length >= (apart === 1 ? 1 : 2) &&
      jobs[other.sentence]?.join(" ") === words
    );
  });
};

/**
 * Whether the quoted words say that the job comes round every `days` days. A
 * month counts as 30 days and a year as 365. Hours and other use never count,
 * nor does a length with nothing that makes it recur.
 */
export function intervalSupported(
  days: number,
  quote: string,
  text: string,
): boolean {
  const places = quotePlaces(quote, text);
  if (places.length === 0) return false;
  const page = laidOutText(text).toLowerCase();
  const flat = page.replace(/\s/g, " ");
  const sentences = sentencesOf(page);
  const all = recurrencesIn(page, flat, sentences);
  const jobs = jobsOf(sentences, flat, all);
  let supported = false;
  for (const place of places) {
    const quoted = all.filter(
      (r) => r.start >= place.start && r.end <= place.end,
    );
    const same = quoted.filter((r) => r.days.includes(days));
    // The same words stand here turned down, and nobody can tell which the
    // answer meant.
    if (same.some((r) => r.refused)) return false;
    if (
      same.length > 0 &&
      quoted.every((r) => r.refused || r.days.includes(days)) &&
      !same.some((r) => hasOther(r, all, flat) || saidOtherwise(r, all, jobs))
    )
      supported = true;
  }
  return supported;
}
