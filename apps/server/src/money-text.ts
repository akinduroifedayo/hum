/**
 * Takes amounts and labour rates out of typed text for an AI, in the languages
 * a site can use (en es fr de pt it nl pl). A bare 420 can't be told from a
 * model number, so it goes, and so does a clause such as `fifteen for the belt`,
 * whose number counts nothing named.
 */

const either = (...parts: RegExp[]) =>
  `(?:${parts.map((part) => part.source).join("|")})`;
const word = (...parts: RegExp[]) =>
  String.raw`(?<!\p{L})${either(...parts)}(?!\p{L})`;

const CODES = Intl.supportedValuesOf("currency").join("|");
const MONEY = word(
  /usd|eur|gbp|aud|cad|chf|jpy|cny|inr|brl|mxn|pln|sek|nok|dkk|czk|huf|zar|ngn|kes|ghs|nzd|sgd|hkd|aed/u,
  /dollars?|bucks|quid|euros?|pounds|sterling|pence|francs?|rupees?|yen|yuan|naira|shillings?|cedis?/u,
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
  /trillions?|(?:mi|bi|tri)ll[oó]n(?:es)?|millardos?|(?:mi|bi|tri)lh(?:ão|ao|ões|oes)|bili(?:ão|ao|ões|oes)/u,
  /[mb]ilion[ei]|miliard[oi]|[mb]ilion(?:y|ów|a)?|miliard(?:y|ów|a)?|mln|mld|mrd/u,
  /\p{L}{0,40}(?:million|milliard|billion|miljoen|miljard|biljoen)\p{L}{0,40}/u,
);
const RATE = word(
  /(?:labou?r|hourly|daily|day|night|weekend|ot|overtime|man-?\s?hour|contractor['’]?s?|technician['’]?s?|fitter['’]?s?|charge-?out)\s+rates?|call[\s-]?out\s+(?:rate|charge)s?|charged\s+at|tariffs?/u,
  /time[\s-]+and[\s-]+(?:a[\s-]+)?(?:half|quarter|third)|double[\s-]+time|tiempo\s+y\s+medio|temps\s+et\s+demi/u,
  /tarifas?|tarifs?|taux\s+(?:horaires?|journaliers?|de\s+main)|taxas?\s+(?:hor[áa]rias?|di[áa]rias?|por\s+hora|de\s+m[ãa]o)|valor[\s-]+hora|tariff[ae]|paga\s+oraria/u,
  /(?:stunden|tages|lohn|verrechnungs)(?:satz|s(?:ä|ae)tzen?|lohn|löhne)|arbeitslohn|(?:uur|dag)?tarie(?:f|ven)|uurlo(?:on|nen)|stawk\p{L}+/u,
);

const LINK =
  /(?:@|for|at|about|around|to|of|by|with|from|and|plus|was|were|is|are|por|pel[ao]|a|de|con|com|y|e|pour|à|avec|et|für|zu|auf|mit|und|per|da|di|voor|op|met|van|en|za|na|do|z|i)(?![\p{L}\p{M}])/u
    .source;
/** Counts, which stay unless they are part of a larger number: `two bolts`. */
const SMALL = word(
  /one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen/u,
  /una?|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieci\p{L}+/u,
  /une|deux|trois|quatre|cinq|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize/u,
  /eins?|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf|(?:drei|vier|fünf|sech|sieb|acht|neun)zehn/u,
  /uma?|dois|duas|três|sete|oito|nove|dez|doze|treze|catorze|dez[ae]ss?e(?:is|te)|dezoito|dez[ae]nove|uno|due|tre|quattro|cinque|sei|sette|otto|dieci|(?:un|do|tre|quattor|quin|se)dici|dici(?:assette|otto|annove)/u,
  /een|één|twee|drie|vijf|zes|zeven|negen|tien|twaalf|(?:der|veer|vijf|zes|zeven|ach|negen)tien/u,
  /jeden|dwa|dwie|trzy|cztery|pi[eę][cć]|sze[sś][cć]|siedem|osiem|dziewi[eę][cć]|dziesi[eę][cć]|\p{L}+na[sś]cie/u,
);
const LARGE = word(
  /(?:twen|thir|fou?r|fif|six|seven|eigh|nine)ty|hundreds?|thousands?|cents?|(?:half\s+)?a\s+grand/u,
  /veint[ei]\p{L}{0,40}|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien|cientos?|\p{L}{1,40}cient[oa]s|quinient[oa]s|mil/u,
  /vingts?|trente|quarante|cinquante|soixante|septante|huitante|octante|nonante|mille/u,
  /\p{L}{0,40}(?:zwanzig|drei(?:ß|ss)ig|vierzig|f(?:ü|ue?)nfzig|sechzig|siebzig|achtzig|neunzig|hundert|tausend)\p{L}{0,40}/u,
  /vinte|trinta|quarenta|cinquenta|sessenta|oitenta|cem|(?:du|tre)zent[oa]s|\p{L}{1,40}cent[oa]s|quinhent[oa]s/u,
  /(?:\p{L}{1,40}mila)?(?:(?:venti|trenta|quaranta|cinquanta|sessanta|settanta|ottanta|novanta)(?:due|tr[eé]|quattro|cinque|sei|sette|nove)?|(?:vent|trent|quarant|cinquant|sessant|settant|ottant|novant)(?:uno?|otto))|\p{L}{0,40}cento\p{L}{0,40}|\p{L}{1,40}mila/u,
  /\p{L}{0,40}(?:twintig|dertig|veertig|vijftig|zestig|zeventig|tachtig|negentig|honderd|duizend)\p{L}{0,40}/u,
  /\p{L}{1,40}dzie(?:[sś]cia?|si[aą]t|stu|si[eę]ciu)|st[ou]|dwie[sś]cie|(?:trzy|cztery)sta|(?:pi[eę][cć]|sze[sś][cć]|siedem|osiem|dziewi[eę][cć])set|tysi[aą]c[ea]?|tysi[eę]cy/u,
);
const WORDS = String.raw`(?:(?:${SMALL}[\s-]+){0,3}${LARGE}(?:[\s-]+(?:(?:and|y|e|et|und|en|i)\s+)?(?:${SMALL}|${LARGE}|(?:k|grand|mio)(?!\p{L})))*|${SMALL}\s+(?:k|grand|mio)(?!\p{L}))`;

/** Units that read as nothing else, so not `a`, `c`, `h`, `m`, `in` or `min`. */
const TECHNICAL =
  /(?:[Nn]m|[kM]?N\/mm2|kN|[cmkuµμ]m|(?:[lLU]|tr|obr|m3)\/min|(?:l|m3|km)\/h|m\/s|mm\/s|rpm|RPM|° ?[CF]?|degrees|m?bars?|psi|PSI|[hkM]Pa|[mk]?V(?:AC|DC|ac|dc)?|kVA|[kM]?W|kWh|[mk]A|[kM]?Hz|[kM]?(?:Ω|Ohm|ohms?)|[km]g|lbs?|oz|ml|dB|ppm)(?![\p{L}\p{N}/-])/u
    .source;
const UNIT = String.raw`(?:${TECHNICAL}|[%"×]|(?:x|m|ft|l|g|c|f|h|s|a|k|grand|min|hours?|minutes?|in(?!\s+\p{L}))(?!\p{L}))`;
const FIGURE = String.raw`(?:(?<!\S)\S*\p{N}\S*|${WORDS})(?:\s*${UNIT}(?!\S*\p{N}))?`;
const FIGURES = new RegExp(
  String.raw`${FIGURE}(?:\s+(?:${LINK}\s+)?${FIGURE})*`,
  "giu",
);
const MEASURED = new RegExp(
  String.raw`(?<!\S)(?<!\p{N}\s)[-+±]?[0-9]+(?:[.,][0-9]+)* ?${TECHNICAL}(?![^\s,.])(?![,.]\S)`,
  "gu",
);
/** `B-52`, unless its letters are a currency's or a joining word's. */
const IDENTIFIER = new RegExp(
  String.raw`(?<!\S)(?!(?:${CODES}|R|RS|KR|KC|ZL|FT|LEI|FR|SFR|US|HK|NT|KSH|TSH|USH|DH|DHS|TK|BS|RP|RM|DM|(?=[A-Z]{2})(?:FOR|AT|TO|OF|BY|WAS|IS|POR|DE|CON|COM|ET|MIT|UND|PER|DA|DI|OP|MET|VAN|EN|ZA|NA|DO))-)[A-Z]{1,3}-[0-9]+(?:-?[A-Z0-9]+)*(?![^\s,.])(?![,.]\S)`,
  "gu",
);

const BEFORE = String.raw`(?:\p{N}|${SMALL}|${LARGE})`;
const AFTER = String.raw`(?:\S{0,3}\p{N}|${SMALL}|${LARGE})`;
const PRICED = new RegExp(
  [
    String.raw`\p{Sc}|${MONEY}|${RATE}`,
    String.raw`(?<!\p{L})(?:rates?|hourly|taux|taxa|satz)\s+(?:${LINK}\s+){0,2}${AFTER}`,
    String.raw`${BEFORE}\s*(?:hourly|p\/?h|(?:\/|(?:per|an?|the|por|a?\s?la|à\s+la|par|pro|je|die|à|na|za)\s|(?:de\s+)?l['’]|all['’])\s*(?:man[\s-]?)?(?:hours?|hrs?|h|day|hora|heure|stunde|std|ora|uur|godz\p{L}*))(?!\p{L})`,
  ].join("|"),
  "iu",
);
/** Only beside a number: `ALL`, `TOP` and `CUP` are codes too. */
const CODED = new RegExp(
  String.raw`(?<!\p{L})(?:${CODES}|[Kk]r|[Rr]s|[Rr]and|R)\.?\s*\p{N}|\p{N}\s*(?:${CODES}|[Kk]r|[Rr]s|[Rr]and|R)(?!\p{L})`,
  "u",
);
const IN_WORDS = new RegExp(WORDS, "iu");
/** In typed text only: an answer may well say `two each time`. */
const EACH = word(
  /each|apiece|ea|total|totaal|razem|cada|chacune?|ciascun[oa]|elk|jeweils|insgesamt|każd[yae]/u,
);
const SHARED = new RegExp(
  String.raw`${EACH}\s+(?:${LINK}\s+)?${AFTER}|${BEFORE}\s*${EACH}`,
  "iu",
);
/** One is also an article, and once, neuf and due have another meaning. */
const NOT_A_COUNT = String.raw`(?!(?:one|un[aeo]?|uma?|eins?|een|één|jeden|once(?!\s+por)|neuf(?!\s+pour)|due\s+to)(?!\p{L}))`;
/** `fifteen for the belt` or `came to fifteen`, not `fifteen bolts`. */
const UNCOUNTED = new RegExp(
  String.raw`${NOT_A_COUNT}${SMALL}(?:[^\p{L}]*$|\s+${LINK})`,
  "iu",
);
const COUNTS = new RegExp(`${NOT_A_COUNT}${SMALL}`, "giu");
const TWO = /^(?:two|dos|deux|zwei|dois|duas|due|twee|dwa|dwie)$/u;
const THREE = /^(?:three|tres|trois|drei|três|tre|drie|trzy)$/u;
const LOOSE = new RegExp(
  String.raw`^(?:[^\p{L}\p{Co}@]*${LINK}(?!\S)){1,4}|^[^\p{L}\p{Co}]+|(?:\s${LINK}[^\p{L}\p{Co}@]*){1,4}$|(?<![^\p{L}\p{M}\p{Co}])[^\p{L}\p{M}\p{Co}]+$`,
  "giu",
);
const CLAUSES = /[;:\n()!?–—]+|(?<!\p{N})[,.]|[,.](?!\p{N})|\s-+\s/u;

const priced = (text: string) => PRICED.test(text) || CODED.test(text);

const words = (text: string) => text.normalize("NFKC").replace(/\s+/gu, " ");

/** Whether an answer names money, a labour rate or an amount-like number in words. */
export const namesMoney = (text: string): boolean => {
  const plain = words(text);
  return (
    priced(plain) ||
    IN_WORDS.test(plain) ||
    plain.split(CLAUSES).some((clause) => UNCOUNTED.test(clause))
  );
};

/**
 * Whether each small number in words in an answer was sent, as that word or as
 * a part's quantity, or is no more than the number of repairs.
 */
export function countsWereSent(answer: string, sent: readonly string[]) {
  const source = words(sent.join(" ")).toLowerCase();
  const typed = new Set(source.match(COUNTS));
  const known = (count: number) =>
    count <= sent.length || source.includes(`"quantity":${count}}`);
  return (words(answer).toLowerCase().match(COUNTS) ?? []).every(
    (word) =>
      typed.has(word) ||
      (TWO.test(word) && known(2)) ||
      (THREE.test(word) && known(3)),
  );
}

// While the rest is taken out, a kept figure is written in private characters.
const KEPT = "0123456789.,";
const hide = (text: string) =>
  text.replace(/[0-9.,]/g, (c) =>
    String.fromCharCode(0xe000 + KEPT.indexOf(c)),
  );
const show = (text: string) =>
  text.replace(/\p{Co}/gu, (c) => KEPT[c.charCodeAt(0) - 0xe000] ?? "");

/**
 * The text without a clause that names money or a labour rate, and without
 * figures but a measurement's or an identifier's. A clause whose small number
 * counts nothing named goes too. Null when nothing is left.
 */
export function withoutMoney(text: string): string | null {
  // JSON would write a control character as an escape, which can hold a digit.
  const plain = text
    .normalize("NFKC")
    .replace(/(?!\n)[\p{Cc}\p{Cs}\p{Co}]/gu, " ")
    .replace(/[^\S\n]+/gu, " ")
    .replace(/(?<!\p{L})n[or]\.?\s?(?=\p{N})/giu, "")
    .trim();
  const clauses = plain
    .replace(MEASURED, hide)
    .replace(IDENTIFIER, hide)
    .split(CLAUSES);
  const kept = clauses.map((clause) => {
    if (priced(clause) || SHARED.test(clause)) return "";
    const bare = clause.replace(FIGURES, " ");
    if (UNCOUNTED.test(bare)) return "";
    if (bare === clause) return /\p{N}/u.test(clause) ? "" : clause.trim();
    return bare.replace(/\s+/g, " ").trim().replace(LOOSE, "").trim();
  });
  if (kept.every((clause, at) => clause === clauses[at]?.trim()))
    return plain || null;
  return (
    kept
      .filter((clause) => /\p{L}/u.test(clause) && !/\p{N}/u.test(clause))
      .map(show)
      .join(", ") || null
  );
}
