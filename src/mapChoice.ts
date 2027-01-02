// タイトルで選んだマップ。切り替えるとページを読み込み直す
export const mapNames = { ascent: "汐見埠頭", sapporo: "サッポロのガソリンスタンド", okinawa: "沖縄・万座ビーチ", egypt: "古代エジプト・全盛期", school: "ミッドナイトのとある中学校", hospital: "悪質な病院" };
export const mapStorageKey = "nagima.map";
export function storedMap(): keyof typeof mapNames {
  try {
    const online = typeof location !== "undefined" && new URLSearchParams(location.search).get("arena");
    if (online === "sapporo" || online === "ascent" || online === "okinawa" || online === "egypt" || online === "school" || online === "hospital") return online;
    const saved = localStorage.getItem(mapStorageKey);
    return saved === "sapporo" || saved === "okinawa" || saved === "egypt" || saved === "school" || saved === "hospital" ? saved : "ascent";
  } catch {
    return "ascent";
  }
}
