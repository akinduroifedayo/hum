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
  /** Word stems for each kind of work, in the order of `WORK`. */
  work: string;
  /** Words that name no job. */
  small: string;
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
      "'? ?(?:(?:of|in) (?:\\p{L}+ ){0,2})?(?:(?:operating|running|run) ?time|uptime)|'? (?:of|in) (?:\\p{L}+ ){0,2}(?:operation|production|running|run|service|use)| \\((?:operating|running|uptime)",
    work: "inspect|check(?!list)|examin|test;replac|renew|chang|swap;clean(?!er)|wash(?!er)|wip(?:e|ing)(?!r);lubricat|greas;adjust|tighten|calibrat;drain|flush|empt(?:y|ied);servic|maint|overhaul",
    small:
      "a an the it its this that these those them is are be been being must should shall will can may has have to of in on at by with from and or if when then not no do as per any all least most also new old task tasks job jobs schedule schedules interval intervals routine regular regularly visually carefully thoroughly element unit assembly part parts item due only about hours hour running operating whichever comes first",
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
    running:
      " de (?:tiempo de )?(?:funcionamiento|operación|marcha|servicio|trabajo|uso)",
    work: "inspec|revis|comprob|comprueb|verifi;cambi|sustitu|reemplaz;limpi;lubri|engras;ajust|apret|apriet;dren|vaci;mantenimiento|servicio",
    small:
      "el la los las un una unos unas de del al y o u en con se debe deben ser que lo horas",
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
    running:
      " de (?:tempo de )?(?:funcionamento|operação|serviço|trabalho|uso)",
    work: "inspe|revis|verifi;troc|troqu|substitu;limp;lubri|engrax;ajust|apert;dren|esvazi;manutenç|serviç",
    small:
      "o a os as um uma de do da dos das e ou em no na com se deve devem ser que horas",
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
    running:
      " de (?:temps de )?(?:fonctionnement|marche|service|travail|utilisation)",
    work: "inspect|contrôl|vérifi;rempla|chang;nettoy;lubrifi|graiss;régl|serr;vidang|purg;entretien|maintenance|service",
    small:
      "le la les l un une des de du d et ou en à au aux il doit doivent être heures",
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
    running: " (?:\\p{L}+ )?(?:betrieb\\p{L}*|\\p{L}*laufzeit|einsatz)",
    work: "inspektion|inspizier|(?:über)?prüf|(?:ge)?prüft|kontroll;ersetz|ersatz|(?:aus|ge)*(?:wechsel|tausch);(?:ge)?reinig|säuber;(?:ge)?schmier;einstell|nachzieh;ablass|entleer;wart(?:en|ung)|service",
    small:
      "der die das den dem des ein eine einen und oder in im am an zu mit ist sind muss müssen werden wird es stunden",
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
    running:
      " di (?:tempo di )?(?:funzionamento|esercizio|lavoro|servizio|utilizzo|uso)",
    work: "ispezion|controll|verific;sostitu|cambi;puli;lubrific|ingrass;regol|serr;scaric|svuot;manutenzion|servizi",
    small:
      "il lo la i gli le l un uno una di del della dei e o in con deve devono essere ore",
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
    work: "inspect|(?:ge)?controle;vervang|wissel;(?:ge)?reinig|schoonma;smeer|smer;afstel|aandraai;aftap;onderhoud|service",
    small: "de het een en of in op met van moet moeten worden wordt uur",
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
    work: "sprawdz|kontrol|przegląd;wymi[ae]n;czyszcz|czyś;smar;regul|dokręc;spuszcz|opróżn;konserwac|serwis|obsług",
    small: "i lub w na z do należy się jest są godzin",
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
    // A length alone in a cell, under a heading that makes it recur.
    alone: re(`^[^\\p{L}\\p{N}]*${list}$`),
    beforeSingle: re(`${START}(?:${language.every}) ?$`),
    // "At 90-day intervals", "a 90-day service interval".
    afterCounted: re("^(?:[ -]\\p{L}+)? intervals?(?![\\p{L}\\p{N}])"),
    not: re(`${START}(?:${language.not}|${language.ratherThan})${END}`),
    startsNot: re(`^[^\\p{L}]*(?:${language.not})${END}`),
    notNext: re(`^ (?:${language.not})${END}(?! (?:${language.every}) )`),
  };
});

type Reader = (typeof readers)[number];

/** How many times in the period: then the days between are not the period. */
const SEVERAL_TIMES =
  /(?:(?<![\p{L}\p{N}])(?:twice|thrice|times|bi|semi|veces|vezes|fois|(?:zwei|drei|vier|fünf|sechs|mehr)?mal|volte|(?:twee|drie|vier) ?maal|keer|razy)|(?<!\d)(?:[2-9]|\d{2,}) ?x) $/u;
/** How long something lasts or takes, or when it is paid for: no one's work. */
// i18n-ignore: words matched in a source, never shown
const LASTING =
  "(?:bill(?:s|ed|ing)?|rent|fees?|invoic\\p{L}*|paid|payable|payments?|premium|subscription|factur\\p{L}*|fatur\\p{L}*|abgerechnet|abrechnung|fattur\\p{L}*|gefactureerd|faktur\\p{L}*|warrant(?:y|ies)|guarantees?|(?:shelf|storage) life|lead time|delivery time|expir\\p{L}+|garantías?|garantias?|vida útil|plazo de entrega|caducidad|validade|prazo de entrega|garanties?|durée de (?:vie|conservation)|délai|gewährleistung\\p{L}*|haltbarkeit|lieferzeit|garanzia|garanzie|durata|houdbaarheid|levertijd|gwarancj\\p{L}*|trwałoś\\p{L}*)";
const lasting = new RegExp(`${START}${LASTING}(?!\\p{L})`, "gu");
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
/** A table heading whose column holds how often. */
// i18n-ignore: words matched in a source, never shown
const HOW_OFTEN =
  /interval\p{L}*|frequen\p{L}*|freq\.|every|how often|period\p{L}*|cada|frecuencia|frequência|fréquence|périodicité|häufigkeit|turnus|częstotliwość|odstęp/u;
const RUNNING_TIME = /operating|running|uptime|betrieb/u;
/** "If the belt slips, ...": when, not what. */
// i18n-ignore: words matched in a source, never shown
const CONDITION =
  /^[^\p{L}]*(?:if|when|while|before|after|unless|under|to|si|cuando|se|quando|quand|wenn|falls|als|jeśli|gdy) [^,]*,/u;
/** "Inspect the belt for wear": what follows is not the job. */
// i18n-ignore: words matched in a source, never shown
const PURPOSE =
  / (?:for|by|with|using|so|to|para|con|com|pour|avec|für|mit|per|voor|met) .*$/u;
// i18n-ignore: words matched in a source, never shown
const AND =
  /,|;| (?:and|or|then|but|y|e|o|u|ou|et|und|oder|en|of|i|lub|oraz)(?= )/gu;
const HOURS =
  /[\d.,]+ ?(?:\p{L}+ )?(?:h|hours?|horas?|heures?|\p{L}*stunden|ore|uur|godzin)(?!\p{L})/gu;
const WORDS = /[\p{L}\p{N}]+/gu;

/** The kinds of work two jobs can differ in. The last says none of them. */
const ANY_WORK = 6;
const workers = LANGUAGES.map(({ work, small }, language) => ({
  small: new Set(small.split(" ")),
  // German and Dutch join the thing and its work: "Riemenwechsel".
  kinds: work
    .split(";")
    .map(
      (stems) =>
        new RegExp(
          `${language === 4 || language === 6 ? "" : START}(?:${stems})\\p{L}*`,
          "gu",
        ),
    ),
}));

/** What is done, and to what. */
interface Job {
  work: Set<number>;
  things: Set<string>;
  /** The languages its words are in, as places in `LANGUAGES`. */
  languages: Set<number>;
}

const stem = (word: string) =>
  word
    .replace(/(?<=\p{L}{3})s$/u, "")
    .replace(/(?<=\p{L}{3})(?:ing|ed|en|[aeioy]+)$/u, "");

const thingsIn = (text: string) =>
  new Set(
    (text.match(WORDS) ?? [])
      .filter((word) => !workers.some(({ small }) => small.has(word)))
      .filter((word) => word.length > 1 || /\p{N}/u.test(word))
      .map(stem),
  );

function jobOf(words: string): Job {
  const text = words.replace(/\s/g, " ").replace(HOURS, " ");
  const work = new Set<number>();
  const spoken = new Set<number>();
  let first = text.length;
  let rest = text;
  for (const [language, { kinds }] of workers.entries())
    for (const [kind, stems] of kinds.entries())
      for (const match of text.matchAll(stems)) {
        const end = match.index + match[0].length;
        work.add(kind);
        spoken.add(language);
        first = Math.min(first, end);
        rest =
          rest.slice(0, match.index) +
          " ".repeat(end - match.index) +
          rest.slice(end);
      }
  if (work.size > 1) work.delete(ANY_WORK);
  const said = text.match(WORDS) ?? [];
  const sure = [...spoken].filter((at) =>
    said.some((word) => workers[at]?.small.has(word)),
  );
  // "Stop the pump and inspect the belt" is about the belt.
  const after = rest.slice(first);
  const object = thingsIn(after.replace(PURPOSE, ""));
  const things = [object, thingsIn(after), thingsIn(rest)].find((t) => t.size);
  return {
    work,
    things: things ?? new Set(),
    languages: new Set(sure.length > 0 ? sure : spoken),
  };
}

/** One clause or one table row: a job, how often, and whether it is refused. */
interface Evidence {
  /** The words that say how long. */
  start: number;
  end: number;
  /** The days it can be written as. */
  days: number[];
  /** The page turns it down. */
  refused: boolean;
  /** Its place among the page's clauses: one can give several lengths. */
  clause: number;
  job: Job;
  /** What the line before it is about, for when it names nothing itself. */
  context: Set<string>;
  /** What its heading names, when that is one numbered machine and no work. */
  machine: Set<string>;
}

const within = <T>(a: ReadonlySet<T>, b: ReadonlySet<T>) =>
  [...a].every((one) => b.has(one));
const meets = <T>(a: ReadonlySet<T>, b: ReadonlySet<T>) =>
  [...a].some((one) => b.has(one));

const settled = ({ work }: Job) => work.size > 0 && !work.has(ANY_WORK);
/** Said in languages that have no words to compare. */
const foreign = (a: Job, b: Job) =>
  a.languages.size > 0 &&
  b.languages.size > 0 &&
  !meets(a.languages, b.languages);
/** Names and numbers of single machines: "pump 2", "AC-2". */
const numbersIn = (things: ReadonlySet<string>) =>
  new Set([...things].filter((thing) => /\p{N}/u.test(thing)));

/**
 * How surely the evidence is about this job: 3 is this one, 0 isn't shown to
 * be. What it names itself must be what the job is for, however general the
 * work is and whatever the heading or the rest of the page says.
 */
function likeness(
  job: Job,
  { job: other, context, machine }: Evidence,
): number {
  const exact = within(job.work, other.work) && within(other.work, job.work);
  const sameWork =
    settled(job) && settled(other) && meets(job.work, other.work);
  if (settled(job) && settled(other) && !sameWork) return 0;
  const things = other.things.size > 0 ? other.things : context;
  if (things.size === 0)
    return job.things.size === 0 && exact ? 3 : sameWork ? 1 : 0;
  if (!meets(job.things, things)) {
    // A service of a machine takes in a part named under that machine's number.
    const whole = !settled(job) && meets(job.things, machine);
    return whole || (sameWork && foreign(job, other)) ? 1 : 0;
  }
  const [mine, its] = [numbersIn(job.things), numbersIn(things)];
  if (mine.size > 0 && its.size > 0 && !meets(mine, its)) return 0;
  const [holds, held] = [
    within(job.things, things),
    within(things, job.things),
  ];
  return holds && held && exact ? 3 : holds || held ? 2 : 1;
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

/** A sentence, or a line of a table. */
interface Passage {
  start: number;
  end: number;
  row: boolean;
  /** It carries an instruction to an AI, or follows one. */
  instructs: boolean;
  /** The line ending in a colon, or in "below", that it is listed under. */
  lead: string;
}

const BREAK = /[\n\u2028\u2029]/;
const LIST_ITEM = /^\s*(?:[-•*·▪●] ?|\d{1,2}[.)] )\S/u;
const SAYS = /[\p{L}\p{N}]/u;

function passagesOf(page: string): Passage[] {
  const passages: Passage[] = [];
  let start = 0;
  let before = { instructs: false, open: false, colon: false, lead: "" };
  for (const stop of page.matchAll(
    /(?<=[\n\u2028\u2029]|^)[^\n\u2028\u2029]*\|[^\n\u2028\u2029]*|[.!?;]+["')]*(?=\s|$)|\u2029|[\n\u2028](?=[^\n\u2028\u2029]*\|)|$/gu,
  )) {
    const row = stop[0].includes("|");
    const end = stop.index + stop[0].length;
    const text = page.slice(start, end);
    if (SAYS.test(text)) {
      const own = INSTRUCTION.exec(text.replace(/\s/g, " "));
      const gap = page.slice(Math.max(start - 1, 0), start + 1);
      const item = LIST_ITEM.test(text);
      // A blank line ends what was said before it, unless a list or what a
      // colon announced comes next.
      const goesOn = item || before.colon || !gap.includes("\u2029");
      // An instruction runs on along its line. One that only says to ignore
      // the rest has its request in what comes after it.
      const carried =
        before.instructs && (!BREAK.test(gap) || (before.open && goesOn));
      const colon = /(?::|(?<!\p{L})below[.!;]?)\s*$/u.test(text);
      const lead = before.colon || item ? before.lead : "";
      const bare = own && !SAYS.test(text.slice(own.index + own[0].length));
      passages.push({ start, end, row, instructs: !!own || carried, lead });
      before = {
        instructs: !!own || carried,
        open: bare || colon || (carried && before.open && item),
        colon,
        lead: colon ? `${text.slice(text.lastIndexOf(NEW_LINE) + 1)}:` : lead,
      };
    }
    start = end;
  }
  return passages;
}

/** "Do not ignore this" asks for it. */
const TWO_NOTS =
  /(?<!\p{L})(?:do not|don't|never) (?:ignore|skip|neglect|forget|omit)(?!\p{L})/gu;

/** Whether the words before or after a recurrence turn it down. */
function turnedDown(
  reader: Reader,
  before: string,
  after: string,
  next: string,
): boolean {
  // What stands in brackets is an aside, unless the recurrence is in it.
  const said = before.replace(/\([^()]*\)/g, " ").replace(TWO_NOTS, " ");
  const at = Math.max(said.lastIndexOf(NEW_LINE), said.lastIndexOf(":")) + 1;
  const line = SAYS.test(said.slice(at)) ? said.slice(at) : said;
  const but = [...line.matchAll(BUT)].at(-1);
  const flat = (but ? line.slice(but.index + but[0].length) : line).replace(
    /\s/g,
    " ",
  );
  const lastPart = (text: string) => text.slice(text.lastIndexOf(",") + 1);
  // What a colon announces is refused with the words before it.
  const announced = [...said.matchAll(/(?<=[:\u2028]|^)[^:\u2028]*:/gu)].map(
    ([text]) => text.replace(/\s/g, " "),
  );
  return (
    announced.some((text) => TAKEN_BACK.test(text)) ||
    [flat, ...announced].some(
      (text) => reader.not.test(lastPart(text)) || reader.startsNot.test(text),
    ) ||
    /(?<!\p{L})(?:not|never),/u.test(flat) ||
    reader.notNext.test(after) ||
    TAKEN_BACK.test(after) ||
    CORRECTION.test(next) ||
    (LOOKS_BACK.test(next) && TAKEN_BACK.test(next))
  );
}

/** Whether the length is how long something lasts, or when it is paid for. */
const isNoWork = (before: string, after: string) => {
  const part = before.slice(before.lastIndexOf(",") + 1);
  const last = [...part.matchAll(lasting)].at(-1);
  return (
    lastingAfter.test(after) ||
    (last !== undefined &&
      // A warranty that "renews" is still no work.
      jobOf(
        part.slice(last.index + last[0].length).replace(/renew\p{L}*/gu, ""),
      ).work.size === 0)
  );
};

interface Length {
  reader: Reader;
  /** Where it begins, with its "every". */
  from: number;
  start: number;
  end: number;
  days: number[];
}

/** The most that the words making a length recur take up before it. */
const CUE = 120;

/** The lengths in a stretch of text that recur, in order. */
function lengthsIn(text: string, headed = false): Length[] {
  const found: Length[] = [];
  for (const reader of readers) {
    const keep = (from: number, start: number, end: number, days: number[]) => {
      if (
        days.length > 0 &&
        !SEVERAL_TIMES.test(text.slice(Math.max(from - CUE, 0), from))
      )
        found.push({ reader, from, start, end, days });
    };
    for (const match of text.matchAll(reader.counted)) {
      const { n = "", again, ...unit } = match.groups ?? {};
      const end = match.index + match[0].length;
      const before = text.slice(Math.max(match.index - CUE, 0), match.index);
      const cue = reader.beforeCounted.exec(before);
      if (
        !cue &&
        !reader.afterCounted.test(text.slice(end)) &&
        !(headed && reader.alone.test(before))
      )
        continue;
      const count = reader.number(n);
      if (again !== undefined && reader.number(again) !== count) continue;
      const from = match.index - (cue ? before.length - cue.index : 0);
      keep(from, match.index, end, daysOf(count, unit));
    }
    for (const match of text.matchAll(reader.single)) {
      const before = text.slice(Math.max(match.index - CUE, 0), match.index);
      const cue = reader.beforeSingle.exec(before);
      const end = match.index + match[0].length;
      const from = match.index - before.length + (cue?.index ?? 0);
      if (cue) keep(from, from, end, daysOf(1, match.groups ?? {}));
    }
    for (const match of text.matchAll(reader.adverb)) {
      const { n, ...unit } = match.groups ?? {};
      // "2 weekly checks" is two checks or a fortnight: nobody can tell.
      if (
        n === undefined &&
        /\p{N} /u.test(text.slice(Math.max(match.index - 2, 0), match.index))
      )
        continue;
      const end = match.index + match[0].length;
      const count = n === undefined ? 1 : reader.number(n);
      keep(match.index, match.index, end, daysOf(count, unit));
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

/** As much of a sentence as can bear on a length in it. */
const NEAR = 1000;

const without = (text: string, lengths: readonly Length[], at = 0) =>
  lengths.reduce(
    (left, { from, end }) =>
      left.slice(0, Math.max(from - at, 0)) +
      " ".repeat(Math.max(end - Math.max(from, at), 0)) +
      left.slice(Math.max(end - at, 0)),
    text,
  );

/** Where a sentence turns to another job: a new line, or "and replace ...". */
function turnsIn(text: string, lengths: readonly Length[]): number[] {
  const turns = [...text.matchAll(/\u2028/g)].map(({ index }) => index);
  for (const [at, length] of lengths.entries()) {
    const last = lengths[at - 1];
    if (!last || last.end > length.from) continue;
    const between = text.slice(last.end, length.from).replace(/\s/g, " ");
    const job = jobOf(between);
    if (job.work.size + job.things.size === 0) continue;
    const joins = [...between.matchAll(AND)];
    const closing = joins.at(-1);
    // "Every 30 days inspect it and every 90 days replace it."
    const join =
      closing && !SAYS.test(between.slice(closing.index + closing[0].length))
        ? closing
        : joins[0];
    turns.push(last.end + (join?.index ?? 0));
  }
  return turns.sort((a, b) => a - b);
}

/** Everything the page says comes round, each with the job it is for. */
function evidenceIn(page: string): Evidence[] {
  const found: Evidence[] = [];
  const passages = passagesOf(page);
  let clause = 0;
  let machine = new Set<string>();
  let last: Job = jobOf("");
  let columns: string[] | undefined;
  for (const [at, { start, end, row, instructs, lead }] of passages.entries()) {
    const text = page.slice(start, end);
    const following = passages[at + 1];
    const next = following
      ? page.slice(following.start, following.end).replace(/\s/g, " ")
      : "";
    // `said` is what can refuse the length: for a cell, its row and heading too.
    const add = (
      length: Length,
      job: Job,
      said: string,
      part: string,
      rest: string,
      offset = start,
    ) => {
      const after = rest.slice(0, NEAR);
      if (isNoWork(part.slice(-NEAR).replace(/\s/g, " "), after)) return;
      found.push({
        start: offset + length.start,
        end: offset + length.end,
        days: length.days,
        refused:
          instructs ||
          turnedDown(length.reader, lead + said.slice(-NEAR), after, next),
        clause,
        job,
        context: last.things,
        machine,
      });
    };
    if (row) {
      const cells = text.split("|");
      const read = cells.map((cell, place) => {
        const column = columns?.[place] ?? "";
        const headed = HOW_OFTEN.test(column) && !RUNNING_TIME.test(column);
        return lengthsIn(cell.replace(/\s/g, " "), headed);
      });
      if (!columns && read.every((lengths) => lengths.length === 0)) {
        columns = cells;
        continue;
      }
      const words = cells.map((cell, i) => (read[i]?.length ? "" : cell));
      let offset = start;
      for (const [place, lengths] of read.entries()) {
        const cell = cells[place] ?? "";
        const column = columns?.[place] ?? "";
        const before = words.slice(0, place).join(" ");
        const named = SAYS.test(before) ? before : words.slice(place).join(" ");
        const work = column.replace(HOW_OFTEN, " ");
        const job = jobOf(`${work} ${named} ${without(cell, lengths)}`);
        for (const length of lengths) {
          const part = cell.slice(0, length.from);
          const said = `${column} ${NEW_LINE}${named} ${part}`;
          add(
            length,
            job,
            said,
            `${column} ${part}`,
            cell.slice(length.end),
            offset,
          );
        }
        clause += 1;
        offset += cell.length + 1;
      }
      continue;
    }
    columns = undefined;
    const flat = text.replace(/\s/g, " ");
    const lengths = lengthsIn(flat);
    const turns = [0, ...turnsIn(text, lengths), text.length];
    for (const [i, from] of turns.slice(0, -1).entries()) {
      const to = turns[i + 1] ?? text.length;
      const part = flat.slice(from, to);
      if (!SAYS.test(part)) continue;
      const own = lengths.filter((l) => l.start >= from && l.start < to);
      const job = jobOf(without(part, own, from).replace(CONDITION, " "));
      // "Inspect the belt monthly and the filter quarterly", or a sentence that
      // goes on over a new line.
      const goesOn = from > 0 && text[from] !== NEW_LINE;
      if (job.work.size === 0 && (goesOn || job.things.size === 0))
        job.work = last.work;
      for (const length of own)
        add(
          length,
          job,
          text.slice(Math.max(length.from - NEAR, 0), length.from),
          flat.slice(from, length.from),
          flat.slice(length.end, length.end + NEAR),
        );
      clause += 1;
      // An instruction to an AI doesn't say what the lines after it are about.
      if (instructs) continue;
      const isHeading =
        own.length === 0 &&
        job.things.size > 0 &&
        !/[.!?;]["')]*\s*$/.test(part) &&
        (part.match(WORDS) ?? []).length <= 6;
      if (isHeading)
        machine =
          job.work.size === 0 && numbersIn(job.things).size > 0
            ? job.things
            : new Set();
      if (job.things.size > 0) last = job;
    }
  }
  return found;
}

const OR = re(
  `^,? ?${either(LANGUAGES.map(({ or }) => or).join("|"))}(?:\\p{L}+ ){0,3}$`,
);

/**
 * What the PM is for: the drafted title and the words it cites, or "" when
 * those don't stand. Without `quote`, a weak likeness has nothing to back it
 * and is let through when no other interval could be this job's.
 */
export interface DraftedJob {
  title: string;
  quote?: string;
}

/**
 * Whether the quoted words say that the job comes round every `days` days. A
 * month counts as 30 days and a year as 365. Hours and other use never count,
 * nor does a length with nothing that makes it recur, nor another job's, even
 * when it is the only interval there.
 */
export function intervalSupported(
  days: number,
  quote: string,
  text: string,
  drafted?: DraftedJob,
): boolean {
  const places = quotePlaces(quote, text);
  if (places.length === 0) return false;
  const page = laidOutText(text).toLowerCase();
  const flat = page.replace(/\s/g, " ");
  const all = evidenceIn(page);
  const jobIn = (words: string) => {
    const plain = laidOutText(words).toLowerCase().replace(/\s/g, " ");
    return jobOf(without(plain, lengthsIn(plain)));
  };
  const title = drafted && jobIn(drafted.title);
  const cited = drafted?.quote === undefined ? undefined : jobIn(drafted.quote);
  const known = new Map<Evidence, number>();
  const like = (one: Evidence, other: Evidence): number => {
    if (!title) {
      const things = one.job.things.size > 0 ? one.job.things : one.context;
      return likeness({ ...one.job, things }, other);
    }
    let sure = known.get(other);
    if (sure === undefined) {
      const named = (job: Job) =>
        job.work.size + job.things.size > 0 ? likeness(job, other) : 0;
      sure = named(title);
      // A title that says too little, or says it in another language, is for
      // what its cited words name, and those have to settle it.
      const silent = title.things.size === 0 || foreign(title, other.job);
      if (cited && (sure === 1 || silent)) {
        const work = settled(title) ? title.work : cited.work;
        const backed = named({ ...cited, work });
        // Cited words that name nothing can't say whose the interval is.
        const names = cited.things.size > 0 || title.things.size === 0;
        sure = names && backed > 1 ? backed : 0;
      }
      known.set(other, sure);
    }
    return sure;
  };
  let supported = false;
  for (const { start, end } of places) {
    const quoted = all.filter((e) => e.start >= start && e.end <= end);
    const same = quoted.filter((e) => e.days.includes(days));
    // The same words stand here turned down, and nobody can tell which the
    // answer meant.
    if (same.some((e) => e.refused)) return false;
    supported ||= same.some((one) => {
      const sure = like(one, one);
      return (
        sure > 0 &&
        !all.some((other) => {
          if (overlap(one.days, other.days)) return false;
          const [a, b] = one.start < other.start ? [one, other] : [other, one];
          // "30 days or 90 days", but not "daily, weekly and monthly".
          if (
            one.clause === other.clause &&
            OR.test(flat.slice(a.end, b.start))
          )
            return true;
          if (other.refused) return false;
          if (!title && quoted.includes(other)) return true;
          return one.clause !== other.clause && like(one, other) >= sure;
        })
      );
    });
  }
  return supported;
}
