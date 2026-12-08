// [Query, expected category, name or alias pattern, [west, south, east, north], network]
// The bounds and identity checks both have to match. A station beside a market scores a miss.
export const queries = [
  ['Grand Palace', 'landmark', /grand palace|พระบรมมหาราชวัง/i, [100.488, 13.746, 100.495, 13.754]],
  ['สยามพารากอน', 'mall', /siam paragon|สยามพารากอน/i, [100.532, 13.744, 100.538, 13.749]],
  ['Wat Arun', 'temple', /wat arun|วัดอรุณ/i, [100.486, 13.741, 100.490, 13.746]],
  ['ตลาดนัดจตุจักร', 'marketplace', /chatuchak|ตลาดนัดจตุจักร/i, [100.547, 13.797, 100.555, 13.804]],
  ['MahaNakhon', 'landmark', /มหานคร|mahanakhon/i, [100.527, 13.722, 100.530, 13.725]],
  ['Don Mueang Airport', 'airport', /^(?:don\s*mueang (?:international )?airport|don\s*muang airport|ท่าอากาศยานดอนเมือง)$/i, [100.592, 13.897, 100.615, 13.942]],
  ['Bang Khun Thian seaside', /^(attraction|park|viewpoint|landmark)$/, /bang khun thian|rak thal[ae]y?|บางขุนเทียน|รักษ์ทะเล|หลักเขต/i, [100.380, 13.490, 100.440, 13.580]],
  ['Min Buri Market', 'marketplace', /min\s*buri|ตลาดมีนบุรี/i, [100.726, 13.811, 100.731, 13.818]],
  ['Lat Krabang KMITL', 'university', /king mongkut|kmitl|เจ้าคุณทหาร/i, [100.767, 13.720, 100.787, 13.735]],
  ['วัดปากน้ำภาษีเจริญ', /^(temple|place_of_worship)$/, /วัดปากน้ำ|wat pak\s*nam/i, [100.468, 13.720, 100.473, 13.724]],
  ['Sukhumvit Soi 11', 'street', /ซอยสุขุมวิท 11$|(?:soi sukhumvit 11|sukhumvit soi 11)$/i, [100.554, 13.739, 100.559, 13.748]],
  ['ถนนพระราม 4', 'street', /^(?:ถนน)?พระราม(?:ที่)? ?[4๔]$|^rama (?:iv|4)(?: road)?$/i, [100.510, 13.700, 100.589, 13.742]],
  ['Ratchadaphisek', 'street', /^ถนนรัชดาภิเษก$|^ratchadaphisek(?: road)?$/i, [100.463, 13.692, 100.583, 13.837]],
  ['Ramkhamhaeng', 'street', /^ถนนรามคำแหง$|^ramkhamhaeng(?: road)?$/i, [100.592, 13.737, 100.746, 13.814]],
  ['Phetkasem', 'street', /^ถนนเพชรเกษม$|^phet\s*kasem(?: road)?$/i, [100.331, 13.687, 100.494, 13.737]],
  ['Bang Na-Trat', 'street', /^ถนนบางนา[–-]ตราด$|^bang\s*na[ -]trat(?: road)?$|^debaratna(?: road)?$|^ถนนเทพรัตน$/, [100.598, 13.655, 100.691, 13.676]],
  ['Charan Sanitwong', 'street', /^ถนนจรัญสนิทวงศ์$|^charan sanit\s*wong(?: road)?$/i, [100.463, 13.724, 100.518, 13.818]],
  ['Vibhavadi Rangsit', 'street', /^ถนนวิภาวดีรังสิต$|^vibhavadi\s*rangsit(?: road)?$/i, [100.545, 13.766, 100.620, 13.956]],
  ['Suwinthawong', 'street', /^ถนนสุวินทวงศ์$|^suwinthawong(?: road)?$/i, [100.723, 13.793, 100.941, 13.829]],
  ['Kanchanaphisek', 'street', /^ถนนกาญจนาภิเษก$|^kanchana\s*phisek(?: road)?$/i, [100.402, 13.590, 100.741, 13.953]],
  ['BTS Asok', 'station', /^(?:อโศก|asok|asoke)$/i, [100.558, 13.735, 100.563, 13.740], 'BTS'],
  ['MRT หลักสอง', 'station', /หลักสอง|lak song/i, [100.405, 13.708, 100.412, 13.715], 'MRT'],
  ['Min Buri MRT', 'station', /^มีนบุรี$|^min buri$/i, [100.730, 13.806, 100.736, 13.812], 'MRT'],
  ['Lat Krabang Airport Rail Link', 'station', /ลาดกระบัง|lat krabang/i, [100.745, 13.725, 100.752, 13.731], 'Airport Rail Link'],
  ['SRT ดอนเมือง', 'station', /ดอนเมือง|don mu[ea]ng/i, [100.596, 13.908, 100.607, 13.926], 'SRT'],
  ['เขตทวีวัฒนา', 'district', /ทวีวัฒนา|thawi watthana/i, [100.340, 13.742, 100.403, 13.805]],
  ['Nong Chok district', 'district', /หนองจอก|nong chok/i, [100.798, 13.789, 100.940, 13.946]],
  ['เขตคลองสามวา', 'district', /คลองสามวา|khlong sam wa/i, [100.669, 13.822, 100.797, 13.958]],
  ['Bang Khun Thian district', 'district', /บางขุนเทียน|bang khun thian/i, [100.372, 13.492, 100.476, 13.674]],
  ['เขตหนองแขม', 'district', /หนองแขม|nong khaem/i, [100.332, 13.655, 100.389, 13.738]]
];

export function isExpected(result, [, kind, label, [west, south, east, north], network]) {
  return result && (typeof kind === 'string' ? result.kind === kind : kind.test(result.kind)) &&
    [result.name, result.alias].some(name => name && label.test(name)) &&
    result.lon >= west && result.lon <= east && result.lat >= south && result.lat <= north &&
    (!network || result.network === network);
}
