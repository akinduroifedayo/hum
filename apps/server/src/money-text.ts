/**
 * Money in text people typed, in the languages a site can use. It errs towards
 * finding money: a lost clause is harmless, a cost let through isn't.
 */

const CODES = Intl.supportedValuesOf("currency").join("|");
const COMMON_CODES =
  /usd|eur|gbp|aud|cad|chf|jpy|cny|inr|brl|mxn|pln|sek|nok|dkk|czk|huf|zar|ngn|kes|ghs|nzd|sgd|hkd|aed/u
    .source;
const CURRENCY_WORDS = [
  /dollars?|bucks|quid|euros?|pounds|sterling|cents?|pence|francs?|rupees?|yen|yuan|naira|shillings?|cedis?/u,
  /dólar(?:es)?|dolar(?:es|ów|y)?|libras|pesos?|reais|franken|centavos?|centimes?|céntimos?|kronor|kroner|korun|zł|złot(?:y|ych|e)/u,
]
  .map((words) => words.source)
  .join("|");
const COST_WORDS = [
  /cost(?:s|ed|ing)?|pric(?:e|ed|es|ing)|paid|pay(?:s|ing|ment|ments)?|spen[dt]|worth|invoiced?|invoices|billed|quoted?|fees?|expenses?|refund(?:ed)?|budget|wages?|salary/u,
  /costes?|costó|costaron|cuestan?|precios?|pagad[oa]s?|pagó|pagar|pagamos|factura(?:do|da|s)?|importe|gastos?/u,
  /coûts?|coûtée?|coute?|prix|payée?|payer|factures?|montant|dépenses?/u,
  /kosten|kostete?n?|gekostet|preise?|bezahlt|rechnung|betrag/u,
  /custos?|custou|custa|custaram|preços?|pagou|pagos?|fatura/u,
  /costo|costi|costat[oi]|costa|prezz[oi]|pagat[oi]|fattura|importo|spesa/u,
  /kostte?n?|prijs|prijzen|betaald|factuur|bedrag/u,
  /koszt(?:y|ów|ował[ao]?|uje)?|cen[aęy]|zapłac(?:ono|ił[ao]?)|faktur[aęy]|kwota/u,
]
  .map((words) => words.source)
  .join("|");

const NUMBER = String.raw`\p{Nd}[\p{Nd}.,]*`;
/** A number and, right after it, the unit that makes it a measurement. */
const MEASURED = String.raw`(?![\p{Nd}.,])(?!\s*(?:%|°|(?:[cmkµ]?m|in|ft|g|kg|lb|oz|ml|l|bar|psi|k?pa|mpa|nm|rpm|hz|k?w|m?a|m?v|c|f|h|min|s|times|hours|minutes)(?!\p{L})))`;

const MARKS = [
  String.raw`\p{Sc}`,
  String.raw`(?<!\p{L})(?:${COMMON_CODES}|${CURRENCY_WORDS}|${COST_WORDS})(?!\p{L})`,
  String.raw`(?<!\p{L})(?:kr|rs|rand)\.?\s*${NUMBER}|${NUMBER}\s*(?:kr|rs|rand)(?!\p{L})`,
  String.raw`\p{Nd}[.,/][-–—]`,
  String.raw`(?<!\p{L})charged\s+${NUMBER}${MEASURED}`,
];
const MARK = new RegExp(MARKS.join("|"), "iu");
/** In capitals only, and beside a number: `ALL`, `TOP` and `CUP` are codes too. */
const CODED = new RegExp(
  String.raw`(?<!\p{L})(?:${CODES})\s*${NUMBER}|${NUMBER}\s*(?:${CODES})(?!\p{L})`,
  "u",
);
/** A number alone between commas, or written as an amount is: `1,420`, `420.00`. */
const BARE_AMOUNT = new RegExp(
  [
    String.raw`(?:^|[,;:(\n]|\s[-–—])\s*${NUMBER}\s*(?:[,;)\n.]|$)`,
    String.raw`(?<![\p{L}\p{Nd}.,])(?:\p{Nd}{1,3}(?:[.,]\p{Nd}{3})+|\p{Nd}+[.,]\p{Nd}{2})${MEASURED}(?!\p{L})`,
  ].join("|"),
  "iu",
);
const PER_UNIT =
  /(?<!\p{L})(?:each|apiece|ea|total|in all|per|cada|chacun|je|cad|ciascun[oa]|elk|każd[yae])(?!\p{L})/iu;

const BESIDE_NUMBER = String.raw`(?:\p{L}{0,3}\p{Sc}|(?:${CODES}|${COMMON_CODES}|${CURRENCY_WORDS}|kr|rs|rand)(?!\p{L})\.?)`;
/** An amount with its currency and the word that leads to it: `for $420`. */
const AMOUNT = new RegExp(
  String.raw`(?:(?<!\p{L})(?:for|at|por|pour|für|per|voor|za|a|à)\s+)?(?:(?<!\p{L})${BESIDE_NUMBER}\s*)?\S*\p{Nd}\S*(?:\s*${BESIDE_NUMBER})?`,
  "giu",
);
const CLAUSES = /[;:\n()!?]+|[,.](?!\p{Nd})|\s[-–—]+\s/u;

/** Whether the text names money, by a sign, a currency or a word for a cost. */
export const namesMoney = (text: string): boolean => {
  const plain = text.normalize("NFKC");
  return MARK.test(plain) || CODED.test(plain);
};

/**
 * The text as typed when it holds no money. Otherwise only what it says
 * besides: no clause that names money, and no number at all, since `2 at 45,
 * $90` has more than one. Null when nothing is left.
 */
export function withoutMoney(text: string): string | null {
  const plain = text.normalize("NFKC");
  if (!namesMoney(plain) && !BARE_AMOUNT.test(plain))
    return text.trim() || null;
  const kept = plain
    .split(CLAUSES)
    .map((clause) => clause.replace(AMOUNT, " ").replace(/\s+/g, " ").trim())
    .filter(
      (clause) =>
        /\p{L}/u.test(clause) &&
        !/\p{Nd}/u.test(clause) &&
        !namesMoney(clause) &&
        !PER_UNIT.test(clause),
    );
  return kept.join(", ") || null;
}
