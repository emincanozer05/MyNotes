/**
 * Country name -> flag. Flags are the 1:1 SVGs of the MIT-licensed
 * "country-flag-icons" package, served from /public/flags/<code>.svg
 * (lower-case ISO 3166-1 alpha-2, plus gb-eng / gb-sct / gb-wls / gb-nir).
 * Country fields are free text, so names are matched in Turkish and English
 * (via Intl.DisplayNames), with common aliases and bare ISO codes.
 */

const CODES = "AC AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET EU FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU IC ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TA TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XA XC XK XO YE YT ZA ZM ZW".split(" ");

/** Extra spellings Intl doesn't produce (normalised keys, see norm()). */
const ALIASES: Record<string, string> = {
  turkey: "TR",
  turkiye: "TR",
  turkei: "TR",
  abd: "US",
  usa: "US",
  amerika: "US",
  "united states of america": "US",
  uk: "GB",
  ingiltere: "GB",
  britanya: "GB",
  "great britain": "GB",
  england: "GB-ENG",
  iskocya: "GB-SCT",
  scotland: "GB-SCT",
  galler: "GB-WLS",
  wales: "GB-WLS",
  "kuzey irlanda": "GB-NIR",
  "northern ireland": "GB-NIR",
  holland: "NL",
  bosna: "BA",
  "bosna hersek": "BA",
  bosnia: "BA",
  "bosnia and herzegovina": "BA",
  makedonya: "MK",
  macedonia: "MK",
  "guney kore": "KR",
  "south korea": "KR",
  korea: "KR",
  "kuzey kore": "KP",
  rusya: "RU",
  russia: "RU",
  "cek cumhuriyeti": "CZ",
  cekya: "CZ",
  czechia: "CZ",
  "czech republic": "CZ",
  "birlesik arap emirlikleri": "AE",
  bae: "AE",
  uae: "AE",
  dubai: "AE",
  iran: "IR",
  vatikan: "VA",
  "fildisi sahili": "CI",
  "ivory coast": "CI",
  avrupa: "EU",
  "avrupa birligi": "EU",
  europe: "EU",
};

/** Lower-case, accent-free, single-spaced key (Turkish-aware). */
function norm(s: string): string {
  return s
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[&.,'’()-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

let lookup: Map<string, string> | null = null;

function buildLookup(): Map<string, string> {
  const map = new Map<string, string>();
  const add = (name: string | undefined, code: string) => {
    if (!name) return;
    const k = norm(name);
    if (k && !map.has(k)) map.set(k, code);
  };
  for (const locale of ["tr", "en"]) {
    let names: Intl.DisplayNames | null = null;
    try {
      names = new Intl.DisplayNames([locale], { type: "region" });
    } catch {
      names = null;
    }
    for (const code of CODES) {
      if (code.length !== 2) continue;
      try {
        add(names?.of(code), code);
      } catch {
        // Unknown region code for this runtime: skip.
      }
    }
  }
  for (const [k, code] of Object.entries(ALIASES)) map.set(norm(k), code);
  return map;
}

/** ISO code ("TR", "GB-SCT") for a free-text country, or null if unknown. */
export function countryCode(country: string | null | undefined): string | null {
  const raw = (country ?? "").trim();
  if (!raw) return null;
  if (/^[a-z]{2}$/i.test(raw) && CODES.includes(raw.toUpperCase())) return raw.toUpperCase();
  lookup ??= buildLookup();
  const k = norm(raw);
  return lookup.get(k) ?? lookup.get(norm(raw.split(/[,/(]/)[0])) ?? null;
}

/** Public URL of a country's round-friendly 1:1 flag, or null. */
export function flagUrl(country: string | null | undefined): string | null {
  const code = countryCode(country);
  return code ? `/flags/${code.toLowerCase()}.svg` : null;
}
