/**
 * Each region's currency, from Unicode CLDR 48 supplemental currencyData
 * (Unicode License v3), as region code + currency code pairs.
 */
// i18n-ignore: Unicode CLDR region and currency codes, data
const PAIRS = `
  ACSHP ADEUR AEAED AFAFN AGXCD AIXCD ALALL AMAMD AOAOA ARARS ASUSD ATEUR
  AUAUD AWAWG AXEUR AZAZN BABAM BBBBD BDBDT BEEUR BFXOF BGEUR BHBHD BIBIF
  BJXOF BLEUR BMBMD BNBND BOBOB BQUSD BRBRL BSBSD BTINR BVNOK BWBWP BYBYN
  BZBZD CACAD CCAUD CDCDF CFXAF CGXAF CHCHF CIXOF CKNZD CLCLP CMXAF CNCNY
  COCOP CRCRC CUCUP CVCVE CWXCG CXAUD CYEUR CZCZK DEEUR DGUSD DJDJF DKDKK
  DMXCD DODOP DZDZD EAEUR ECUSD EEEUR EGEGP EHMAD ERERN ESEUR ETETB EUEUR
  FIEUR FJFJD FKFKP FMUSD FODKK FREUR GAXAF GBGBP GDXCD GEGEL GFEUR GGGBP
  GHGHS GIGIP GLDKK GMGMD GNGNF GPEUR GQXAF GREUR GSGBP GTGTQ GUUSD GWXOF
  GYGYD HKHKD HMAUD HNHNL HREUR HTUSD HUHUF ICEUR IDIDR IEEUR ILILS IMGBP
  ININR IOUSD IQIQD IRIRR ISISK ITEUR JEGBP JMJMD JOJOD JPJPY KEKES KGKGS
  KHKHR KIAUD KMKMF KNXCD KPKPW KRKRW KWKWD KYKYD KZKZT LALAK LBLBP LCXCD
  LICHF LKLKR LRLRD LSLSL LTEUR LUEUR LVEUR LYLYD MAMAD MCEUR MDMDL MEEUR
  MFEUR MGMGA MHUSD MKMKD MLXOF MMMMK MNMNT MOMOP MPUSD MQEUR MRMRU MSXCD
  MTEUR MUMUR MVMVR MWMWK MXMXN MYMYR MZMZN NAZAR NCXPF NEXOF NFAUD NGNGN
  NINIO NLEUR NONOK NPNPR NRAUD NUNZD NZNZD OMOMR PAUSD PEPEN PFXPF PGPGK
  PHPHP PKPKR PLPLN PMEUR PNNZD PRUSD PSJOD PTEUR PWUSD PYPYG QAQAR REEUR
  RORON RSRSD RURUB RWRWF SASAR SBSBD SCSCR SDSDG SESEK SGSGD SHSHP SIEUR
  SJNOK SKEUR SLSLE SMEUR SNXOF SOSOS SRSRD SSSSP STSTN SVUSD SXXCG SYSYP
  SZSZL TAGBP TCUSD TDXAF TFEUR TGXOF THTHB TJTJS TKNZD TLUSD TMTMT TNTND
  TOTOP TRTRY TTTTD TVAUD TWTWD TZTZS UAUAH UGUGX UMUSD USUSD UYUYU UZUZS
  VAEUR VCXCD VEVES VGUSD VIUSD VNVND VUVUV WFXPF WSWST XKEUR YEYER YTEUR
  ZAZAR ZMZMW ZWUSD
`;

const BY_REGION: ReadonlyMap<string, string> = new Map(
  PAIRS.trim()
    .split(/\s+/)
    .map((pair) => [pair.slice(0, 2), pair.slice(2)]),
);

/** The currency of a locale's region (`en-US` → `USD`), when it names one. */
export function currencyForLocale(locale: string): string | undefined {
  const region = /[-_]([A-Z]{2})(?=[-_]|$)/.exec(locale)?.[1];
  return region ? BY_REGION.get(region) : undefined;
}

/**
 * A currency in sentence case, then its code: `US dollar (USD)`. The bare
 * code when this JavaScript engine has no name for it.
 */
export function currencyLabel(code: string, locale: string): string {
  let name = "";
  try {
    name = new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
      currencyDisplay: "name",
      maximumFractionDigits: 0,
    })
      .formatToParts(1)
      .filter((part) => part.type === "currency")
      .map((part) => part.value)
      .join("")
      .trim();
  } catch {
    return code;
  }
  if (!name || name === code) return code;
  if (/^en\b/i.test(locale)) name = englishUnitCase(name, code);
  return `${name[0]?.toLocaleUpperCase(locale)}${name.slice(1)} (${code})`;
}

/** Words CLDR English writes in lower case just before the unit. */
const LOWER_WORDS = new Set(["convertible", "new", "drawing"]);
/**
 * Hermes names currencies in title case (`US Dollar`); CLDR, which Node and
 * browsers use, keeps only the proper adjective capitalised (`US dollar`).
 * A name already in CLDR's case is left alone.
 */
function englishUnitCase(name: string, code: string): string {
  const words = name.split(" ");
  const titled = words.every((word) => !/^\p{Ll}/u.test(word));
  if (words.length < 2 || !titled) return name;
  const last = words.length - 1;
  return words
    .map((word, i) => {
      if (i === 0 || word === word.toUpperCase()) return word;
      const lower = word.toLowerCase();
      if (i === last) return code === "AFN" ? word : lower;
      return i === last - 1 && LOWER_WORDS.has(lower) ? lower : word;
    })
    .join(" ");
}
