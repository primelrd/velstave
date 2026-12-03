const rows = [
  ['keys.title', 'Keyboard', 'Klaviatur', 'Teclado', 'Clavier', 'Klaviatur', 'لوحة المفاتيح', 'キーボード'],
  ['keys.velocity', 'Velocity', 'Anslagsstyrka', 'Intensidad', 'Vélocité', 'Anschlagstärke', 'قوة العزف', 'ベロシティ'],
  ['keys.sustain', 'Sustain', 'Sustain', 'Sostener', 'Sustain', 'Halten', 'استمرار', 'サステイン'],
  ['keys.scale', 'Scale', 'Skala', 'Escala', 'Gamme', 'Tonleiter', 'السلم', 'スケール'],
  ['keys.off', 'Off', 'Av', 'Desactivado', 'Désactivé', 'Aus', 'إيقاف', 'オフ'],
  ['keys.major', 'Major', 'Dur', 'Mayor', 'Majeure', 'Dur', 'كبير', 'メジャー'],
  ['keys.minor', 'Minor', 'Moll', 'Menor', 'Mineure', 'Moll', 'صغير', 'マイナー'],
  ['keys.pentatonic', 'Pentatonic', 'Pentatonisk', 'Pentatónica', 'Pentatonique', 'Pentatonisch', 'خماسي', 'ペンタトニック'],
  ['keys.chord', 'Chord', 'Ackord', 'Acorde', 'Accord', 'Akkord', 'الوتر', 'コード'],
  ['keys.fifth', 'Fifth', 'Kvint', 'Quinta', 'Quinte', 'Quinte', 'خامس', '5度'],
  ['keys.octave', 'Octave', 'Oktav', 'Octava', 'Octave', 'Oktave', 'الأوكتاف', 'オクターブ'],
  ['keys.lower', 'Octave down', 'Oktav ned', 'Bajar octava', 'Octave inférieure', 'Oktave tiefer', 'خفض الأوكتاف', 'オクターブ下'],
  ['keys.higher', 'Octave up', 'Oktav upp', 'Subir octava', 'Octave supérieure', 'Oktave höher', 'رفع الأوكتاف', 'オクターブ上'],
  ['keys.patch', 'Instrument patch', 'Instrumentljud', 'Sonido de instrumento', 'Son d’instrument', 'Instrumentklang', 'صوت الآلة', '楽器音色'],
  ['keys.highlight', 'Highlight scale', 'Markera skalan', 'Resaltar escala', 'Afficher la gamme', 'Tonleiter markieren', 'تمييز السلم', 'スケールを表示'],
  ['keys.help', 'A W S E D F T G Y H U J K · Z/X octave · MIDI CC64 sustain', 'A W S E D F T G Y H U J K · Z/X oktav · MIDI CC64 sustain', 'A W S E D F T G Y H U J K · Z/X octava · MIDI CC64 sustain', 'A W S E D F T G Y H U J K · Z/X octave · MIDI CC64 sustain', 'A W S E D F T G Y H U J K · Z/X Oktave · MIDI CC64 Halten', 'A W S E D F T G Y H U J K · Z/X أوكتاف · MIDI CC64 استمرار', 'A W S E D F T G Y H U J K · Z/X オクターブ · MIDI CC64 サステイン'],
];
export const KEYBOARD_STRINGS = Object.fromEntries(['en', 'sv', 'es', 'fr', 'de', 'ar', 'ja'].map((code, i) => [code, Object.fromEntries(rows.map(row => [row[0], row[i + 1]]))]));
