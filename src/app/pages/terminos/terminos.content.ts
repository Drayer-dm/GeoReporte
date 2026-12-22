/**
 * Términos de uso y política de privacidad de GeoReporte.
 * Plantilla académica en lenguaje claro: no es un documento legal revisado por un abogado.
 * Si cambia el contenido de fondo, sube TERMS_VERSION.
 */
export const TERMS_VERSION = '1.0';
export const TERMS_UPDATED = '22 de diciembre de 2026';

export interface TermsSection {
  id: string;
  title: string;
  paragraphs?: readonly string[];
  items?: readonly string[];
}

export const TERMS_INTRO =
  'Aquí te contamos qué datos usa GeoReporte, para qué, con quién se comparten y qué puedes hacer con ellos. Al crear tu cuenta aceptas estos términos.';

export const TERMS_SECTIONS: readonly TermsSection[] = [
  {
    id: 'que-es',
    title: 'Qué es GeoReporte',
    paragraphs: [
      'GeoReporte es una aplicación académica, desarrollada para el Examen Final de Desarrollo de Aplicaciones Móviles (IF206IINF) del Instituto Profesional San Sebastián, para reportar incidencias en la vía pública: baches, luminarias apagadas, microbasurales, señalética dañada y fugas de agua.',
      'No es un canal oficial: los reportes no se envían a ninguna municipalidad ni servicio público. Ante una emergencia, llama a los servicios correspondientes.',
    ],
  },
  {
    id: 'datos',
    title: 'Datos que usamos',
    items: [
      'Tu cuenta: nombre, correo y contraseña. La contraseña la guarda y verifica Firebase; la app nunca la conoce.',
      'Tus reportes: categoría, título, descripción, prioridad, foto, ubicación GPS con su precisión, dirección, clima del momento y fecha.',
      'En tu teléfono: una copia de los reportes para usar la app sin conexión y la cola de lo que aún no se envía.',
      'No usamos publicidad, cookies de seguimiento ni herramientas de analítica.',
    ],
  },
  {
    id: 'para-que',
    title: 'Para qué los usamos',
    items: [
      'Mostrar las incidencias en el mapa y en el listado.',
      'Ubicar cada incidencia y completar su dirección y el clima.',
      'Identificar al autor de cada reporte, para que solo esa persona pueda editarlo, cambiar su estado o eliminarlo.',
    ],
    paragraphs: ['Nunca usamos tus datos para publicidad ni los vendemos.'],
  },
  {
    id: 'quien-ve',
    title: 'Quién ve tus reportes',
    paragraphs: [
      'Todas las personas con cuenta en GeoReporte ven los reportes de todos: categoría, descripción, foto, ubicación, dirección y fecha. Tu nombre y tu correo no se muestran a otros usuarios.',
      'Sin una sesión iniciada no se puede ver ningún reporte ni ninguna foto.',
    ],
  },
  {
    id: 'servicios',
    title: 'Servicios externos',
    paragraphs: ['Para funcionar, la app usa estos servicios, cada uno con su propia política de privacidad:'],
    items: [
      'Firebase Authentication (Google): crea tu cuenta y verifica tu inicio de sesión.',
      'Supabase (servidores en São Paulo, Brasil): guarda los reportes y las fotos.',
      'OpenStreetMap Nominatim: recibe las coordenadas del reporte para obtener la dirección.',
      'Open-Meteo: recibe las coordenadas redondeadas a cerca de 1 km para obtener el clima.',
      'Mapas de OpenStreetMap: recibe la zona del mapa que estás mirando para dibujarla.',
    ],
  },
  {
    id: 'fotos',
    title: 'Fotos y respeto a otras personas',
    items: [
      'Fotografía la incidencia, no a las personas: evita rostros, patentes de vehículos y el interior de viviendas.',
      'No subas contenido ofensivo, ilegal ni ajeno a la incidencia.',
      'Las fotos se guardan en un almacenamiento privado y solo se ven con una sesión iniciada.',
    ],
  },
  {
    id: 'uso',
    title: 'Uso aceptable',
    items: [
      'Reporta información verdadera y de incidencias reales.',
      'No crees reportes falsos o repetidos ni suplantes a otra persona.',
      'Los reportes que no cumplan estas reglas pueden ser eliminados.',
    ],
  },
  {
    id: 'conservacion',
    title: 'Cuánto tiempo se guardan',
    paragraphs: [
      'Los reportes se guardan mientras dure el proyecto académico o hasta que los elimines. Al eliminar un reporte se borra también su foto.',
      'Al cerrar sesión se borra la copia guardada en tu teléfono; si tenías reportes sin enviar, se conservan para enviarlos la próxima vez que entres.',
    ],
  },
  {
    id: 'derechos',
    title: 'Tus derechos',
    paragraphs: [
      'Según la normativa chilena de protección de datos personales (Ley 19.628 y Ley 21.719), puedes pedir acceso a tus datos y su corrección, eliminación o portabilidad, y oponerte a su uso.',
      'Puedes editar y eliminar tus reportes directamente desde la app. Para eliminar tu cuenta o hacer otra solicitud, escribe al equipo del proyecto.',
    ],
  },
  {
    id: 'contacto',
    title: 'Responsable y contacto',
    paragraphs: [
      'Responsable: equipo del proyecto GeoReporte (Examen Final IF206IINF, Instituto Profesional San Sebastián). El contacto figura en el informe del proyecto.',
    ],
  },
];

export const TERMS_DISCLAIMER =
  'Documento de un proyecto académico, redactado como plantilla en lenguaje claro. No es un documento legal revisado por un abogado.';

/** Textos del aviso que se muestra una vez, antes de que el sistema pida cada permiso. */
export const PERMISSION_COPY = {
  location: {
    header: 'Tu ubicación',
    message:
      'GeoReporte usa tu ubicación para marcar dónde está la incidencia y mostrarte las cercanas. Solo se guarda la ubicación de los reportes que envías.',
  },
  camera: {
    header: 'La cámara',
    message:
      'La cámara se usa solo para la foto de evidencia del reporte. Fotografía la incidencia y evita que salgan rostros o patentes.',
  },
} as const;
