import type {
  A2AAgentRecord,
  AgentLanguageCode,
  AgentRegion,
} from "../../packages/core/src/types";
import type { LocaleCode } from "./locales";

export const REGION_ORDER: readonly AgentRegion[] = [
  "global",
  "cn",
  "na",
  "eu",
  "apac",
  "mena",
  "latam",
] as const;

export const LANGUAGE_ORDER: readonly AgentLanguageCode[] = [
  "en",
  "zh",
  "ja",
  "ko",
  "ar",
  "de",
  "fr",
  "pt",
  "es",
] as const;

export interface GeoFieldLabels {
  regionLabel: string;
  languageLabel: string;
  regionHint: string;
  languageHint: string;
  multilingualShort: string;
}

export const GEO_FIELD_LABELS: Record<LocaleCode, GeoFieldLabels> = {
  en: {
    regionLabel: "Region",
    languageLabel: "Language",
    regionHint: "Primary service region or compliance zone",
    languageHint: "Languages supported by this A2A agent",
    multilingualShort: "Multilingual",
  },
  zh: {
    regionLabel: "服务地区",
    languageLabel: "支持语言",
    regionHint: "主要服务覆盖区域或本地合规范围",
    languageHint: "该 A2A 应用原生支持交互的语言",
    multilingualShort: "多语言",
  },
  de: {
    regionLabel: "Region",
    languageLabel: "Sprache",
    regionHint: "Primäre Serviceregion oder Compliance-Zone",
    languageHint: "Von diesem A2A-Agenten unterstützte Sprachen",
    multilingualShort: "Mehrsprachig",
  },
  fr: {
    regionLabel: "Région",
    languageLabel: "Langue",
    regionHint: "Région de service principale",
    languageHint: "Langues prises en charge par cet agent A2A",
    multilingualShort: "Multilingue",
  },
  ja: {
    regionLabel: "地域",
    languageLabel: "対応言語",
    regionHint: "主なサービス提供地域",
    languageHint: "この A2A エージェントが対応する言語",
    multilingualShort: "多言語",
  },
  ko: {
    regionLabel: "지역",
    languageLabel: "지원 언어",
    regionHint: "주요 서비스 제공 지역",
    languageHint: "이 A2A 에이전트가 지원하는 언어",
    multilingualShort: "다국어",
  },
  pt: {
    regionLabel: "Região",
    languageLabel: "Idioma",
    regionHint: "Região principal de atendimento",
    languageHint: "Idiomas suportados por este agente A2A",
    multilingualShort: "Multilíngue",
  },
  ar: {
    regionLabel: "المنطقة",
    languageLabel: "اللغة",
    regionHint: "منطقة الخدمة الأساسية",
    languageHint: "اللغات التي يدعمها هذا الوكيل",
    multilingualShort: "متعدد اللغات",
  },
};

export const REGION_LABELS: Record<LocaleCode, Record<AgentRegion, string>> = {
  en: {
    global: "Global",
    cn: "China",
    na: "N. America",
    eu: "Europe",
    apac: "APAC",
    mena: "Middle East",
    latam: "LatAm",
  },
  zh: {
    global: "全球",
    cn: "中国",
    na: "北美",
    eu: "欧洲",
    apac: "亚太",
    mena: "中东",
    latam: "拉美",
  },
  de: {
    global: "Global",
    cn: "China",
    na: "Nordamerika",
    eu: "Europa",
    apac: "APAC",
    mena: "Naher Osten",
    latam: "Lateinamerika",
  },
  fr: {
    global: "Mondial",
    cn: "Chine",
    na: "Am. du Nord",
    eu: "Europe",
    apac: "APAC",
    mena: "Moyen-Orient",
    latam: "Am. Latine",
  },
  ja: {
    global: "グローバル",
    cn: "中国",
    na: "北米",
    eu: "欧州",
    apac: "アジア太平洋",
    mena: "中東",
    latam: "中南米",
  },
  ko: {
    global: "글로벌",
    cn: "중국",
    na: "북미",
    eu: "유럽",
    apac: "아태",
    mena: "중동",
    latam: "중남미",
  },
  pt: {
    global: "Global",
    cn: "China",
    na: "Am. do Norte",
    eu: "Europa",
    apac: "APAC",
    mena: "Oriente Médio",
    latam: "Am. Latina",
  },
  ar: {
    global: "عالمي",
    cn: "الصين",
    na: "أمريكا الشمالية",
    eu: "أوروبا",
    apac: "آسيا والمحيط الهادئ",
    mena: "الشرق الأوسط",
    latam: "أمريكا اللاتينية",
  },
};

export const LANGUAGE_LABELS: Record<LocaleCode, Record<AgentLanguageCode, string>> = {
  en: {
    en: "English",
    zh: "Chinese",
    ja: "Japanese",
    ko: "Korean",
    ar: "Arabic",
    de: "German",
    fr: "French",
    pt: "Portuguese",
    es: "Spanish",
  },
  zh: {
    en: "英文",
    zh: "中文",
    ja: "日语",
    ko: "韩语",
    ar: "阿拉伯语",
    de: "德语",
    fr: "法语",
    pt: "葡语",
    es: "西语",
  },
  de: {
    en: "Englisch",
    zh: "Chinesisch",
    ja: "Japanisch",
    ko: "Koreanisch",
    ar: "Arabisch",
    de: "Deutsch",
    fr: "Französisch",
    pt: "Portugiesisch",
    es: "Spanisch",
  },
  fr: {
    en: "Anglais",
    zh: "Chinois",
    ja: "Japonais",
    ko: "Coréen",
    ar: "Arabe",
    de: "Allemand",
    fr: "Français",
    pt: "Portugais",
    es: "Espagnol",
  },
  ja: {
    en: "英語",
    zh: "中国語",
    ja: "日本語",
    ko: "韓国語",
    ar: "アラビア語",
    de: "ドイツ語",
    fr: "フランス語",
    pt: "ポルトガル語",
    es: "スペイン語",
  },
  ko: {
    en: "영어",
    zh: "중국어",
    ja: "일본어",
    ko: "한국어",
    ar: "아랍어",
    de: "독일어",
    fr: "프랑스어",
    pt: "포르투갈어",
    es: "스페인어",
  },
  pt: {
    en: "Inglês",
    zh: "Chinês",
    ja: "Japonês",
    ko: "Coreano",
    ar: "Árabe",
    de: "Alemão",
    fr: "Francês",
    pt: "Português",
    es: "Espanhol",
  },
  ar: {
    en: "الإنجليزية",
    zh: "الصينية",
    ja: "اليابانية",
    ko: "الكورية",
    ar: "العربية",
    de: "الألمانية",
    fr: "الفرنسية",
    pt: "البرتغالية",
    es: "الإسبانية",
  },
};

const COUNTRY_NAMES: Record<string, { en: string; zh: string; ja: string; ko: string; ar: string; de: string; fr: string; pt: string }> = {
  CN: { en: "China", zh: "中国", ja: "中国", ko: "중국", ar: "الصين", de: "China", fr: "Chine", pt: "China" },
  HK: { en: "Hong Kong", zh: "中国香港", ja: "香港", ko: "홍콩", ar: "هونغ كونغ", de: "Hongkong", fr: "Hong Kong", pt: "Hong Kong" },
  JP: { en: "Japan", zh: "日本", ja: "日本", ko: "일본", ar: "اليابان", de: "Japan", fr: "Japon", pt: "Japão" },
  KR: { en: "South Korea", zh: "韩国", ja: "韓国", ko: "한국", ar: "كوريا الجنوبية", de: "Südkorea", fr: "Corée du Sud", pt: "Coreia do Sul" },
  AE: { en: "UAE", zh: "阿联酋", ja: "UAE", ko: "UAE", ar: "الإمارات", de: "VAE", fr: "Émirats", pt: "EAU" },
  MA: { en: "Morocco", zh: "摩洛哥", ja: "モロッコ", ko: "모로코", ar: "المغرب", de: "Marokko", fr: "Maroc", pt: "Marrocos" },
  KE: { en: "Kenya", zh: "肯尼亚", ja: "ケニア", ko: "케냐", ar: "كينيا", de: "Kenia", fr: "Kenya", pt: "Quênia" },
  US: { en: "US", zh: "美国", ja: "米国", ko: "미국", ar: "الولايات المتحدة", de: "USA", fr: "États-Unis", pt: "EUA" },
  CA: { en: "Canada", zh: "加拿大", ja: "カナダ", ko: "캐나다", ar: "كندا", de: "Kanada", fr: "Canada", pt: "Canadá" },
  GB: { en: "UK", zh: "英国", ja: "英国", ko: "영국", ar: "المملكة المتحدة", de: "UK", fr: "Royaume-Uni", pt: "Reino Unido" },
  FR: { en: "France", zh: "法国", ja: "フランス", ko: "프랑스", ar: "فرنسا", de: "Frankreich", fr: "France", pt: "França" },
  DE: { en: "Germany", zh: "德国", ja: "ドイツ", ko: "독일", ar: "ألمانيا", de: "Deutschland", fr: "Allemagne", pt: "Alemanha" },
  ES: { en: "Spain", zh: "西班牙", ja: "スペイン", ko: "스페인", ar: "إسبانيا", de: "Spanien", fr: "Espagne", pt: "Espanha" },
  IT: { en: "Italy", zh: "意大利", ja: "イタリア", ko: "이탈리아", ar: "إيطاليا", de: "Italien", fr: "Italie", pt: "Itália" },
  NL: { en: "Netherlands", zh: "荷兰", ja: "オランダ", ko: "네덜란드", ar: "هولندا", de: "Niederlande", fr: "Pays-Bas", pt: "Países Baixos" },
  CH: { en: "Switzerland", zh: "瑞士", ja: "スイス", ko: "스위스", ar: "سويسرا", de: "Schweiz", fr: "Suisse", pt: "Suíça" },
  PL: { en: "Poland", zh: "波兰", ja: "ポーランド", ko: "폴란드", ar: "بولندا", de: "Polen", fr: "Pologne", pt: "Polônia" },
  IS: { en: "Iceland", zh: "冰岛", ja: "アイスランド", ko: "아이슬란드", ar: "آيسلندا", de: "Island", fr: "Islande", pt: "Islândia" },
  RU: { en: "Russia", zh: "俄罗斯", ja: "ロシア", ko: "러시아", ar: "روسيا", de: "Russland", fr: "Russie", pt: "Rússia" },
  EU: { en: "EU", zh: "欧盟", ja: "EU", ko: "EU", ar: "الاتحاد الأوروبي", de: "EU", fr: "UE", pt: "UE" },
  AU: { en: "Australia", zh: "澳大利亚", ja: "豪州", ko: "호주", ar: "أستراليا", de: "Australien", fr: "Australie", pt: "Austrália" },
  IN: { en: "India", zh: "印度", ja: "インド", ko: "인도", ar: "الهند", de: "Indien", fr: "Inde", pt: "Índia" },
  TH: { en: "Thailand", zh: "泰国", ja: "タイ", ko: "태국", ar: "تايلاند", de: "Thailand", fr: "Thaïlande", pt: "Tailândia" },
  SG: { en: "Singapore", zh: "新加坡", ja: "シンガポール", ko: "싱가포르", ar: "سنغافورة", de: "Singapur", fr: "Singapour", pt: "Singapura" },
  UZ: { en: "Uzbekistan", zh: "乌兹别克斯坦", ja: "ウズベキスタン", ko: "우즈베키스탄", ar: "أوزبكستان", de: "Usbekistan", fr: "Ouzbékistan", pt: "Uzbequistão" },
  BR: { en: "Brazil", zh: "巴西", ja: "ブラジル", ko: "브라질", ar: "البرازيل", de: "Brasilien", fr: "Brésil", pt: "Brasil" },
  MX: { en: "Mexico", zh: "墨西哥", ja: "メキシコ", ko: "멕시코", ar: "المكسيك", de: "Mexiko", fr: "Mexique", pt: "México" },
};

export function getRegionLabel(region: AgentRegion, locale: LocaleCode): string {
  return (REGION_LABELS[locale] ?? REGION_LABELS.en)[region] ?? region;
}

export function getLanguageLabel(lang: AgentLanguageCode, locale: LocaleCode): string {
  return (LANGUAGE_LABELS[locale] ?? LANGUAGE_LABELS.en)[lang] ?? lang.toUpperCase();
}

export function getCountryLabel(countryCode: string | undefined, locale: LocaleCode): string | null {
  if (!countryCode) return null;
  const entry = COUNTRY_NAMES[countryCode.toUpperCase()];
  if (!entry) return countryCode.toUpperCase();
  return entry[locale] ?? entry.en;
}

/**
 * Quiet localized subtitle annotation shown ONLY for localized/regional or non-English-only agents.
 * Returns null for standard global English-only agents so leaderboard rows stay minimal and calm.
 */
export function formatQuietGeoAnnotation(
  agent: Pick<A2AAgentRecord, "region" | "countryCode" | "languages">,
  locale: LocaleCode
): string | null {
  const region = agent.region ?? "global";
  const langs = agent.languages && agent.languages.length > 0 ? agent.languages : (["en"] as AgentLanguageCode[]);
  const nonEnLangs = langs.filter((l) => l !== "en");
  const isRegional = region !== "global";

  if (!isRegional && nonEnLangs.length === 0) {
    return null;
  }

  const placeLabel = isRegional
    ? getCountryLabel(agent.countryCode, locale) ?? getRegionLabel(region, locale)
    : null;

  const langText =
    nonEnLangs.length === 0
      ? null
      : nonEnLangs.length <= 2
        ? nonEnLangs.map((l) => getLanguageLabel(l, locale)).join("/")
        : `${nonEnLangs
            .slice(0, 2)
            .map((l) => getLanguageLabel(l, locale))
            .join("/")} +${nonEnLangs.length - 2}`;

  if (placeLabel && langText) {
    return `${placeLabel} · ${langText}`;
  }
  return placeLabel || langText;
}

/**
 * Builds a compact multilingual search string for client-side keyword search
 * (e.g., typing "中国", "中文", "Japan", "한국", "Arabic", "Dubai", "EU").
 */
export function getAgentGeoSearchText(
  agent: Pick<A2AAgentRecord, "region" | "countryCode" | "languages">
): string {
  const tokens: string[] = [];
  const region = agent.region ?? "global";
  tokens.push(region);
  for (const loc of ["en", "zh", "ja", "ko", "ar"] as const) {
    tokens.push(REGION_LABELS[loc][region]);
  }
  if (agent.countryCode) {
    const code = agent.countryCode.toUpperCase();
    tokens.push(code);
    const entry = COUNTRY_NAMES[code];
    if (entry) {
      tokens.push(entry.en, entry.zh, entry.ja, entry.ko, entry.ar, entry.fr, entry.de, entry.pt);
    }
    if (code === "AE") tokens.push("dubai", "迪拜", "middle east", "mena");
    if (code === "KR") tokens.push("korea", "seoul", "首尔");
    if (code === "JP") tokens.push("tokyo", "东京");
  }
  for (const lang of agent.languages ?? ["en"]) {
    tokens.push(lang);
    for (const loc of ["en", "zh", "ja", "ko", "ar"] as const) {
      tokens.push(LANGUAGE_LABELS[loc][lang]);
    }
  }
  return tokens.join(" ").toLowerCase();
}
