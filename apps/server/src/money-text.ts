/**
 * What an AI may be sent of typed text, and what Hum may show of it (#1477).
 * Any number may be an amount, in the languages a site can use (en es fr de pt
 * it nl pl), so a clause that holds one goes whole. What stays is a clause
 * whose only figures are a measurement or an identifier, or that counts one,
 * two or three of something it names.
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
const EACH = word(
  /each|apiece|ea|total|totaal|razem|cada|chacune?|ciascun[oa]|elk|jeweils|insgesamt|każd[yae]/u,
);

const ONE = word(/one|un[aeo]?|uma?|eine?|een|één|jeden/u);
const FEW = word(
  /two|three|dos|tres|deux|trois|zwei|drei|dois|duas|três|due(?!\s+to(?!\p{L}))|tre|twee|drie|dwa|dwie|trzy/u,
);
/** More than three, `once` (eleven in Spanish) and `neuf` (also new) included. */
const MANY = word(
  /four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen/u,
  /cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieci\p{L}+/u,
  /quatre|cinq|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize/u,
  /vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf|(?:drei|vier|fünf|sech|sieb|acht|neun)zehn/u,
  /sete|oito|nove|dez|doze|treze|catorze|dez[ae]ss?e(?:is|te)|dezoito|dez[ae]nove/u,
  /quattro|cinque|sei|sette|otto|dieci|(?:un|do|tre|quattor|quin|se)dici|dici(?:assette|otto|annove)/u,
  /vijf|zes|zeven|negen|tien|twaalf|(?:der|veer|vijf|zes|zeven|ach|negen)tien/u,
  /cztery|pi[eę][cć]|sze[sś][cć]|siedem|osiem|dziewi[eę][cć]|dziesi[eę][cć]|\p{L}+na[sś]cie/u,
);
const LARGE = word(
  /trillions?|(?:mi|bi|tri)ll[oó]n(?:es)?|millardos?|(?:mi|bi|tri)lh(?:ão|ao|ões|oes)|bili(?:ão|ao|ões|oes)/u,
  /[mb]ilion[ei]|miliard[oi]|[mb]ilion(?:y|ów|a)?|miliard(?:y|ów|a)?|mln|mld|mrd/u,
  /\p{L}{0,40}(?:million|milliard|billion|miljoen|miljard|biljoen)\p{L}{0,40}/u,
  /dozens?|docenas?|douzaines?|dutzend|dúzias?|dozzin[ae]|dozijn|tuzin(?:y|ów)?/u,
  /(?:twen|thir|fou?r|fif|six|seven|eigh|nine)ty|hundreds?|thousands?|cents?|(?:half\s+)?a\s+grand/u,
  /veint[ei]\p{L}{0,40}|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien|cientos?|\p{L}{1,40}cient[oa]s|quinient[oa]s|mil/u,
  /vingts?|trente|quarante|cinquante|soixante|septante|huitante|octante|nonante|mille/u,
  /\p{L}{0,40}(?:zwanzig|drei(?:ß|ss)ig|vierzig|f(?:ü|ue?)nfzig|sechzig|siebzig|achtzig|neunzig|hundert|tausend)\p{L}{0,40}/u,
  /vinte|trinta|quarenta|cinquenta|sessenta|oitenta|cem|(?:du|tre)zent[oa]s|\p{L}{1,40}cent[oa]s|quinhent[oa]s/u,
  /(?:\p{L}{1,40}mila)?(?:(?:venti|trenta|quaranta|cinquanta|sessanta|settanta|ottanta|novanta)(?:due|tr[eé]|quattro|cinque|sei|sette|nove)?|(?:vent|trent|quarant|cinquant|sessant|settant|ottant|novant)(?:uno?|otto))|\p{L}{0,40}cento\p{L}{0,40}|\p{L}{1,40}mila/u,
  /\p{L}{0,40}(?:twintig|dertig|veertig|vijftig|zestig|zeventig|tachtig|negentig|honderd|duizend)\p{L}{0,40}/u,
  /\p{L}{1,40}dzie(?:[sś]cia?|si[aą]t|stu|si[eę]ciu)|st[ou]|dwie[sś]cie|(?:trzy|cztery)sta|(?:pi[eę][cć]|sze[sś][cć]|siedem|osiem|dziewi[eę][cć])set|tysi[aą]c[ea]?|tysi[eę]cy/u,
);

/** What each currency is called, for one, two and five of it, by its main word. */
const CURRENCIES = [
  ...new Set(
    ["en", "de", "nl", "es", "fr", "pt", "it", "pl"].flatMap((language, at) =>
      Intl.supportedValuesOf("currency").flatMap((currency) =>
        [1, 2, 5].flatMap((count) => {
          const name = new Intl.NumberFormat(language, {
            style: "currency",
            currency,
            currencyDisplay: "name",
            maximumFractionDigits: 0,
          })
            .formatToParts(count)
            .find(({ type }) => type === "currency")
            ?.value.toLowerCase()
            .replace(/\(.*?\)/g, "")
            .match(/\p{L}+/gu);
          // `South African rand`, but `rand sudafricano`.
          return (at < 3 ? name?.at(-1) : name?.[0]) ?? [];
        }),
      ),
    ),
  ),
].join("|");

/** `two for the belt`, `came to two`, `two each` or `two rand`, not `two bolts`. */
const FEW_OF_NOTHING = String.raw`${FEW}[^\p{L}]*(?:$|(?:${LINK}|an|hourly|k|grand|mio|${EACH}|${CURRENCIES})(?!\p{L}))|${ONE}[^\p{L}]*(?:${CURRENCIES})(?!\p{L})`;

/** Units that read as nothing else, so not `a`, `c`, `h`, `m`, `in` or `min`. */
const TECHNICAL =
  /(?:[Nn]m|[kM]?N\/mm2|kN|[cmkuµμ]m|(?:[lLU]|tr|obr|m3)\/min|(?:l|m3|km)\/h|m\/s|mm\/s|rpm|RPM|° ?[CF]?|degrees|m?bars?|psi|PSI|[hkM]Pa|[mk]?V(?:AC|DC|ac|dc)?|kVA|[kM]?W|kWh|[mk]A|[kM]?Hz|[kM]?(?:Ω|Ohm|ohms?)|[km]g|lbs?|oz|ml|dB|ppm)(?![\p{L}\p{N}/-])/u
    .source;
const MEASURED = new RegExp(
  String.raw`(?<!\S)(?<!\p{N}\s)[-+±]?[0-9]+(?:[.,][0-9]+)* ?${TECHNICAL}(?![^\s,.])(?![,.]\S)`,
  "gu",
);
/** `B-52`, unless its letters are a currency's or a joining word's. */
const IDENTIFIER = new RegExp(
  String.raw`(?<!\S)(?!(?:${CODES}|R|RS|KR|KC|ZL|FT|LEI|FR|SFR|US|HK|NT|KSH|TSH|USH|DH|DHS|TK|BS|RP|RM|DM|(?=[A-Z]{2})(?:FOR|AT|TO|OF|BY|WAS|IS|POR|DE|CON|COM|ET|MIT|UND|PER|DA|DI|OP|MET|VAN|EN|ZA|NA|DO))-)[A-Z]{1,3}-[0-9]+(?:-?[A-Z0-9]+)*(?![^\s,.])(?![,.]\S)`,
  "gu",
);

const UNSAFE = new RegExp(
  String.raw`\p{N}|\p{Sc}|${MONEY}|${RATE}|${MANY}|${LARGE}|${FEW_OF_NOTHING}`,
  "iu",
);
const CLAUSES = /[;:()!?–—]+|(?<!\p{N})[,.]|[,.](?!\p{N})|\s-+\s/u;

/** One line, with no character that can't be seen or that JSON would escape. */
export const plainLine = (text: string) =>
  text
    .normalize("NFKC")
    .replace(/\p{Cf}/gu, "")
    .replace(/[\p{Cc}\p{Cs}\p{Co}\s]+/gu, " ")
    .trim();

// While a clause is checked, a figure that may stay is in private characters.
const KEPT = "0123456789.,";
const hide = (text: string) =>
  text.replace(/[0-9.,]/g, (c) =>
    String.fromCharCode(0xe000 + KEPT.indexOf(c)),
  );
const show = (text: string) =>
  text.replace(/\p{Co}/gu, (c) => KEPT[c.charCodeAt(0) - 0xe000] ?? "");

/**
 * A `plainLine` without each clause that names money or a rate, or holds a
 * number that may be an amount. Null when nothing is left.
 */
export function withoutMoney(line: string): string | null {
  const clauses = line
    // The stop in `no. 6208` ends no clause.
    .replace(/(?<!\p{L})(n[or])\.(?=\s?\p{N})/giu, "$1")
    .replace(MEASURED, hide)
    .replace(IDENTIFIER, hide)
    .split(CLAUSES);
  const kept = clauses.filter((clause) => !UNSAFE.test(clause));
  const text =
    kept.length === clauses.length
      ? line
      : kept
          .map((clause) => show(clause).trim())
          .filter(Boolean)
          .join(", ");
  return /\p{L}/u.test(text) ? text : null;
}
