// Contenido de cada escena. Para agregar una escena nueva, se añade aquí
// y se agrega su imagen al archivo de marcadores (public/assets/targets.mind).
export const EJEMPLARES_POR_ESCENA = 10;

export const ESCENAS = [
  {
    id: 'nac',
    prefijo: 'NAC',
    nombre: 'Nacimiento ayacuchano',
    descripcion:
      'Los pastores de las alturas llegan cantando al pesebre con su ovejita, guitarra y pandereta. ' +
      'Es la Navidad andina tal como la cuentan los retablistas de Huamanga.',
    musica: 'Villancico andino con guitarra y pandereta',
    narracion:
      'Esa noche, en lo alto de los Andes, una estrella brilló sobre el pesebre. ' +
      'Los pastores bajaron de las alturas con su ovejita, y la música llenó el aire: ' +
      'una guitarra, una pandereta y voces que cantaban en la oscuridad. ' +
      'Así nace la Navidad en Ayacucho, entre flores, montañas y canto. ' +
      'Los artesanos de Huamanga guardan esta historia dentro de un retablo, para que nunca se olvide. ' +
      'Y hoy, gracias a tu celular, vuelve a cobrar vida.',
    audio: '/assets/audio/nac.mp3',
    audioVoz: '/assets/audio/nac_voz.mp3',
    audioMusica: '/assets/audio/nac_musica.mp3',
    targetIndex: 0,
    // Marcadores (public/assets/targets.mind): 0 = retablo cerrado, 2 = retablo abierto
    targets: [0, 2],
    vistas: { 0: 'cerrado', 2: 'abierto' },
    figuras: ['/assets/fig/nac_0.png', '/assets/fig/nac_1.png', '/assets/fig/nac_2.png'],
  },
  {
    id: 'tij',
    prefijo: 'TIJ',
    nombre: 'Danza de las tijeras',
    descripcion:
      'El danzaq baila al ritmo del violín y el arpa, haciendo sonar sus tijeras de acero. ' +
      'Desde 2010 es Patrimonio Cultural Inmaterial de la Humanidad (UNESCO).',
    musica: 'Violín y arpa del danzaq',
    narracion:
      'Al ritmo del violín y el arpa, el danzaq desafía a la tierra con sus tijeras de acero. ' +
      'Salta, gira y vuelve a caer, como si las montañas le prestaran su fuerza. ' +
      'Dicen que su arte nace de un pacto con los apus, los espíritus de los cerros. ' +
      'Desde dos mil diez, la danza de las tijeras es Patrimonio Cultural Inmaterial de la Humanidad. ' +
      'Los retablistas de Huamanga la guardan en madera y color, y hoy, en tu celular, vuelve a bailar.',
    audio: '/assets/audio/tij.mp3',
    audioVoz: '/assets/audio/tij_voz.mp3',
    audioMusica: '/assets/audio/tij_musica.mp3',
    targetIndex: 1,
    // 1 = retablo cerrado, 3 = retablo abierto
    targets: [1, 3],
    vistas: { 1: 'cerrado', 3: 'abierto' },
    figuras: ['/assets/fig/tij_0.png', '/assets/fig/tij_1.png', '/assets/fig/tij_2.png'],
  },
];

export const escenaPorId = (id) => ESCENAS.find((e) => e.id === id);
