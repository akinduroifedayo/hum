/**
 * Typed text for an AI, with no figure and no money, in the languages a site
 * can use. A bare 420 can't be told from a model number, so no digit stays.
 */

const CODES = Intl.supportedValuesOf("currency").join("|");
const MONEY = new RegExp(
  String.raw`\p{Sc}|(?<!\p{L})(?:${[
    /usd|eur|gbp|aud|cad|chf|jpy|cny|inr|brl|mxn|pln|sek|nok|dkk|czk|huf|zar|ngn|kes|ghs|nzd|sgd|hkd|aed/u,
    /dollars?|bucks|quid|euros?|pounds|sterling|cents?|pence|francs?|rupees?|yen|yuan|naira|shillings?|cedis?/u,
    /dólar(?:es)?|dolar(?:es|ów|y)?|libras|pesos?|reais|franken|centavos?|centimes?|céntimos?|kronor|kroner|korun|zł|złot(?:y|ych|e)/u,
    /vat|iva|tva|mwst|ust|btw/u,
    /cost(?:s|ed|ing)?|pric(?:e|ed|es|ing)|paid|pay(?:s|ing|ment|ments)?|spen[dt]|worth|invoiced?|invoices|billed|quoted?|fees?|expenses?|refund(?:ed)?|budget|wages?|salary/u,
    /costes?|costó|costaron|cuestan?|precios?|pagad[oa]s?|pagó|pagar|pagamos|factura(?:do|da|s)?|importe|gastos?/u,
    /coûts?|coûtée?|coute?|prix|payée?|payer|factures?|montant|dépenses?/u,
    /kosten|kostete?n?|gekostet|preise?|bezahlt|rechnung|betrag/u,
    /custos?|custou|custa|custaram|preços?|pagou|pagos?|fatura/u,
    /costo|costi|costat[oi]|costa|prezz[oi]|pagat[oi]|fattura|importo|spesa/u,
    /kostte?n?|prijs|prijzen|betaald|factuur|bedrag/u,
    /koszt(?:y|ów|ował[ao]?|uje)?|cen[aęy]|zapłac(?:ono|ił[ao]?)|faktur[aęy]|kwota/u,
    /hundreds?|thousands?|\p{L}*(?:hundert|tausend|honderd|duizend)\p{L}*/u,
    /cien|cientos?|\p{L}+cient[oa]s|quinient[oa]s|mil|cem|\p{L}*cent[oa]s?|quinhent[oa]s|mille|\p{L}+(?:cento|mila)/u,
    /sto|dwieście|(?:trzy|cztery)sta|(?:pięć|sześć|siedem|osiem|dziewięć)set|tysiąc[ea]?|tysięcy/u,
  ]
    .map((words) => words.source)
    .join("|")})(?!\p{L})`,
  "iu",
);
/** Only beside a number: `ALL`, `TOP` and `CUP` are codes too. */
const CODED = new RegExp(
  String.raw`(?<!\p{L})(?:${CODES}|[Kk]r|[Rr]s|[Rr]and)\.?\s*\p{N}|\p{N}\s*(?:${CODES}|[Kk]r|[Rr]s|[Rr]and)(?!\p{L})`,
  "u",
);
/** In typed text only: an answer may well say `each time`. */
const PRICE_HINT =
  /(?<!\p{L})(?:each|apiece|total|totaal|razem|cada|chacune?|ciascun[oa]|elk|jeweils|insgesamt|każd[yae])(?!\p{L})/iu;

const LINK =
  /(?:@|for|at|about|around|to|of|by|with|from|and|plus|was|were|is|are|por|a|de|con|com|y|e|pour|à|avec|et|für|zu|auf|mit|und|per|da|di|voor|op|met|van|en|za|na|do|z|i)(?![\p{L}\p{M}])/u
    .source;
const UNIT =
  /(?:[%"×]|°\s*[cf]?|(?:x|[cmkµμ]?m|ft|k?g|lbs?|oz|m?l|bar|psi|[km]?pa|nm|rpm|hz|k?w|ma|m?v|c|f|h|s|min|hours?|minutes?|in(?!\s+\p{L}))(?!\p{L}))/u
    .source;
const FIGURE = String.raw`(?<!\S)\S*\p{N}\S*(?:\s*${UNIT}(?!\S*\p{N}))?`;
const FIGURES = new RegExp(
  String.raw`${FIGURE}(?:\s+(?:${LINK}\s+)?${FIGURE})*`,
  "giu",
);
/** What a dropped figure leaves hanging at either end: `for about`, `@`. */
const LOOSE = new RegExp(
  String.raw`^(?:[^\p{L}@]*${LINK}(?!\S))+|^[^\p{L}]+|(?:\s+${LINK}[^\p{L}@]*)+$|[^\p{L}\p{M}]+$`,
  "giu",
);
const CLAUSES = /[;:\n()!?–—]+|(?<!\p{N})[,.]|[,.](?!\p{N})|\s-+\s/u;

/** Whether the text names money, by a sign, a currency or a word for it. */
export const namesMoney = (text: string): boolean => {
  const plain = text.normalize("NFKC");
  return MONEY.test(plain) || CODED.test(plain);
};

/**
 * The text without its figures, in any script, and without the clauses that
 * name money. Null when nothing is left.
 */
export function withoutMoney(text: string): string | null {
  // JSON would write a control character as an escape, which can hold a digit.
  const plain = text
    .normalize("NFKC")
    .replace(/(?!\n)[\p{Cc}\p{Cs}]/gu, " ")
    .replace(/(?<!\p{L})n[or]\.?\s*(?=\p{N})/giu, "");
  const priced = (part: string) => namesMoney(part) || PRICE_HINT.test(part);
  if (!/\p{N}/u.test(plain) && !priced(plain)) return plain.trim() || null;
  const kept = plain
    .split(CLAUSES)
    .filter((clause) => /\p{L}/u.test(clause) && !priced(clause))
    .map((clause) =>
      /\p{N}/u.test(clause)
        ? clause.replace(FIGURES, " ").replace(LOOSE, "")
        : clause,
    )
    .map((clause) => clause.replace(/\s+/g, " ").trim())
    .filter((clause) => clause && !/\p{N}/u.test(clause));
  return kept.join(", ") || null;
}
