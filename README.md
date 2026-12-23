# GeoReporte

Aplicación móvil híbrida para **reportar y consultar incidencias urbanas en la vía pública**: baches, luminarias apagadas, microbasurales, señalética dañada y fugas de agua. Cada reporte lleva categoría, foto, coordenadas GPS, dirección legible y el clima del momento, y se sincroniza con una API REST real. La app funciona también sin conexión.

Examen Final IF206IINF · Desarrollo de Aplicaciones Móviles · Instituto Profesional San Sebastián.

## Tecnologías

| Capa | Tecnología |
|---|---|
| Interfaz | Ionic 9.1 + Angular 22 (componentes standalone, signals, sin zone.js) |
| Nativo | Capacitor 9.2 (Android): Camera, Geolocation, Network, Haptics, Preferences, Status Bar |
| Mapa | Leaflet 1.9 con teselas de OpenStreetMap |
| Autenticación | Firebase Authentication (correo y contraseña) |
| Datos y fotos | Supabase: API REST (PostgREST) y Storage |
| Enriquecimiento | OpenStreetMap Nominatim (dirección) y Open-Meteo (clima) |
| Calidad | Vitest, ESLint, Prettier |

## Requisitos

- Node.js 22.22 o superior (22 LTS, 24 LTS o 26) y npm 10 o superior.
- Ionic CLI: `npm install -g @ionic/cli` (opcional; también sirve `npm start`).
- Para Android: Android Studio con el SDK de Android y JDK 21.

## Instalación

1. Instala las dependencias:

   ```bash
   npm install
   ```

2. Crea el archivo de configuración a partir de la plantilla y completa los valores:

   ```bash
   cp .env.example .env
   ```

   | Variable | Dónde se obtiene |
   |---|---|
   | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Supabase → Project Settings → API Keys (solo la clave **publicable** `sb_publishable_…`) |
   | `FIREBASE_*` | Firebase → Configuración del proyecto → Tus apps → app web (objeto `firebaseConfig`) |

   `.env` no se sube a git. El script `scripts/generar-env.mjs` genera con él `src/environments/env.generated.ts` (que tampoco se versiona) y se niega a usar una clave secreta de Supabase. Se ejecuta solo con `npm start`, `npm run build`, `npm run test:unit` e `ionic serve`; a mano, con `npm run env`.

   > **Para la evaluación:** el `.zip` de entrega ya incluye el `.env` con los valores del proyecto. Son claves públicas de cliente, que de todos modos viajan dentro de la app; la protección de los datos está en las reglas RLS del servidor. Con ese `.zip` basta con `npm install` e `ionic serve`; este paso 2 no hace falta.

## Ejecutar en el navegador

```bash
ionic serve
```

Abre `http://localhost:8100`. Con `npm start` la app queda en `http://localhost:4200`. Al entrar se pide iniciar sesión o crear una cuenta.

## Compilar para Android

```bash
npm run build
```

```bash
npx cap sync android
```

```bash
npx cap open android
```

Desde Android Studio se ejecuta en un emulador o en un dispositivo. Para generar el APK de depuración por terminal:

```bash
cd android && ./gradlew assembleDebug
```

El APK queda en `android/app/build/outputs/apk/debug/app-debug.apk`. Si Gradle no encuentra el SDK, crea `android/local.properties` con `sdk.dir=/ruta/a/Android/Sdk`.

## Pruebas y calidad

```bash
npm run test:unit
```

```bash
npm run lint
```

Pruebas de extremo a extremo con Playwright (la primera vez hay que descargar su navegador):

```bash
npx playwright install chromium
```

```bash
npm run test:e2e
```

Prueba instrumentada, con un emulador o dispositivo conectado:

```bash
cd android && ./gradlew connectedDebugAndroidTest
```

## Empaquetar para la entrega

```bash
npm run empaquetar
```

Crea `../EX_PROYECTO_DURAN_DRAYER.zip`, junto a la carpeta del proyecto. Solo incluye los archivos que git no ignora, más el `.env`. Quedan fuera `node_modules/`, `.angular/`, `www/`, `dist/`, `.gradle/` y `android/app/build/`, y el script comprueba que no se haya colado ninguna de esas carpetas.

## APIs utilizadas

| Servicio | URL base | Uso |
|---|---|---|
| Supabase REST | `https://fhbsadhjdjdromtyxhxf.supabase.co/rest/v1/reports` | CRUD de reportes: `GET` (listar), `POST` (crear), `PATCH` (editar y cambiar estado), `DELETE` (eliminar) |
| Supabase Storage | `https://fhbsadhjdjdromtyxhxf.supabase.co/storage/v1/object/report-photos/…` | Subir, firmar (`/object/sign/report-photos`) y borrar las fotos de evidencia |
| Firebase Authentication | `https://identitytoolkit.googleapis.com` y `https://securetoken.googleapis.com` | Registro, inicio de sesión, recuperación de contraseña y renovación del token (vía SDK) |
| OpenStreetMap Nominatim | `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=…&lon=…` | Dirección legible (calle y comuna) a partir de las coordenadas GPS |
| Open-Meteo | `https://api.open-meteo.com/v1/forecast?latitude=…&longitude=…&current=temperature_2m,weather_code,is_day` | Temperatura y condición climática al registrar la incidencia |
| Teselas de OpenStreetMap | `https://tile.openstreetmap.org/{z}/{x}/{y}.png` | Cartografía del mapa |

Las peticiones a Supabase llevan la cabecera `apikey` (clave publicable) y `Authorization: Bearer <token de Firebase>`. Un interceptor HTTP las añade solo para el dominio de Supabase.

## Funcionalidades

- **Mapa a pantalla completa** con pines por categoría, agrupación de pines cercanos, búsqueda, filtros y un panel inferior de tres alturas.
- **Reporte rápido en tres toques:** foto, ubicación GPS autocompletada y categoría. La dirección y el clima se obtienen solos.
- **Listado** con buscador, filtros por estado, scroll infinito y actualización con pull-to-refresh.
- **Detalle, edición, cambio de estado y eliminación.** Solo el autor puede modificar sus reportes.
- **Modo sin conexión:**
  - Al abrir se muestran los últimos reportes guardados.
  - Lo creado sin red queda en una cola persistente que se envía sola al recuperar la conexión.
  - La pestaña **Cola** permite sincronizar o reintentar a mano.
- **Periféricos:** cámara con compresión de la foto, GPS con precisión, estado de red y vibración háptica. Los permisos se piden en contexto.

## Optimización de red

| Práctica | Dónde |
|---|---|
| Caché local offline-first con `@capacitor/preferences` y cola persistente | `src/app/core/storage/`, `src/app/core/state/` |
| Debounce y cancelación de la solicitud anterior (`debounceTime` + `switchMap`) al geocodificar mientras se mueve el pin; debounce de 300 ms en el buscador | `src/app/core/api/geocoding.service.ts`, `src/app/pages/reportes/` |
| Timeouts y reintentos con espera exponencial, solo ante fallos transitorios | `src/app/core/http/resilience.ts` |
| Interceptor HTTP para cabeceras comunes y medición de latencia, más traducción centralizada de errores HTTP | `src/app/core/http/` |
| Scroll infinito y carga diferida de pantallas | `src/app/pages/reportes/`, `src/app/app.routes.ts` |
| Fotos comprimidas (calidad 70 %, máximo 1280 px) | `src/app/core/services/peripherals.service.ts` |
| Skeletons, spinners e `ion-refresher` | Pantallas Mapa, Reportes y Cola |

En modo desarrollo, la consola muestra cada petición con su estado y su tiempo (`[HTTP] GET /rest/v1/reports → 200 · 143 ms`).

## Seguridad

- **Acceso a los datos:** lo controlan reglas RLS de Supabase que verifican el token de Firebase del proyecto. Todos los usuarios ven los reportes; solo el autor los edita o borra. El folio, el autor y el estado inicial los asigna el servidor.
- **Fotos:** van a un bucket privado y se leen con URL firmada. Cada usuario solo escribe en su carpeta.
- **Claves:** no se guarda ninguna clave en el repositorio.
- **CSP:** una política de seguridad de contenido limita la app a los servicios de esta lista.

## Recrear el backend (opcional)

Para usar un proyecto propio de Supabase y Firebase:

1. **Firebase:** activa *Authentication → Correo electrónico/contraseña* y registra una app web.
2. **Supabase:** crea un proyecto y, en *Authentication → Sign In / Providers → Third-Party Auth*, añade Firebase con el ID de tu proyecto.
3. Ejecuta en el SQL Editor de Supabase, en orden:
   1. los archivos de `supabase/migrations/`;
   2. `supabase/seed.sql`, que carga 14 reportes de ejemplo.
   
   Antes, reemplaza `georeporte-cecf6` por el ID de tu proyecto Firebase.
4. Reemplaza el dominio de Supabase en la política CSP de `src/index.html` y completa `.env`.

## Estructura

```
src/app/
├── core/
│   ├── api/       cliente REST de Supabase, Nominatim y Open-Meteo (DTOs y mapeo)
│   ├── auth/      Firebase Auth, guards y validaciones
│   ├── http/      interceptores, errores HTTP, reintentos y métricas de red
│   ├── state/     store de reportes, cola offline y conectividad
│   ├── storage/   caché local con Preferences
│   ├── services/  periféricos (cámara, GPS, red, vibración) y mensajes
│   └── models/    modelo de datos y validación
├── pages/         login, registro, mapa, reportes, cola, detalle, edición, guía visual
└── shared/        panel inferior, formulario de reporte, ficha, filas y chips
supabase/          migraciones SQL y datos de ejemplo
scripts/           generador del entorno desde .env y empaquetado de la entrega
e2e/               pruebas de extremo a extremo (Playwright)
```

## Créditos

- Datos del mapa y direcciones © colaboradores de [OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL).
- Datos meteorológicos de [Open-Meteo](https://open-meteo.com/) (CC BY 4.0).
- Mapa con [Leaflet](https://leafletjs.com/).
