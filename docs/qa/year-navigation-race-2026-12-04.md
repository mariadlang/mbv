# MBV-02 · Cambio de año y conservación del borrador mensual

Estado: corrección local en revisión; no publicada. Base de la PR 5: `5176eba5f05a013a4b6cbf44f6253fce11ce416e`. Se conservan sus cambios de demo, navegación H052 y expectativas aprobadas.

## Causa demostrada

La corrida remota [47228548292](https://github.com/mariadlang/mbv/actions/runs/47228548292) terminó con 183 aprobadas, 1 fallida y 24 omitidas. El caso fue `an existing month outside the trial horizon remains available in read-only mode`. Falló antes de ejecutar Guardar plan, no en una aserción del permiso de lectura.

La traza original sitúa el comienzo del clic con unos 19,9 segundos disponibles. El botón fue retirado del DOM unos 0,23 segundos después; ampliar el timeout no recuperaría ese formulario. Los eventos posteriores de Fast Refresh no acreditan por sí solos una causa.

Se reprodujo el mismo fallo en Windows/Chromium, base 5176eba, mediante la prueba original sin cambiar aserciones ni 30 segundos de timeout. Un segundo intento instrumentado confirmó esta secuencia, en milisegundos desde la carga de la página:

| Tiempo | Estado observado |
|---|---|
| 4449,3 | La instancia anterior muestra 2027 de forma optimista; la URL ya cambió |
| 4697,0 | Se abre el formulario de marzo en esa instancia |
| 4918,9 | El borrador contiene «Preparar un resultado futuro» |
| 5126,9 | Se desmonta la instancia mensual |
| 5135,0 | La instancia nueva arranca sin formulario y con borrador vacío |
| 5138,2 | El padre confirma la clave de ruta anual con year=2027 |

`PlanningPage` se identifica con la ruta completa en `PlannerApp`. El selector actualizaba el año local inmediatamente y también iniciaba una navegación diferida. Permitía abrir y escribir en un formulario que esa navegación todavía iba a desmontar. Es un defecto de interacción de la aplicación, no una expectativa obsoleta del test. No demuestra eliminación de planes ya persistidos.

## Corrección mínima

Sólo el cambio de año de Mi año confirma la navegación de forma síncrona y obtiene el año de la instancia correspondiente a esa ruta. Se elimina la actualización optimista duplicada. Se utiliza la opción documentada [flushSync de useNavigate](https://reactrouter.com/api/hooks/useNavigate), con el router de datos ya existente. No se modifica el router global, la persistencia, los permisos, la marca ni los textos.

La instrumentación temporal fue retirada. La prueba original queda intacta. Una regresión nueva en escritorio y móvil abre y guarda inmediatamente después de seleccionar el año; no introduce recarga ni demora entre esos pasos.

## Evidencia y controles

- Antes: 1 fallo original local; 1 fallo instrumentado separado, ambos con el mismo desmontaje.
- Después: prueba original 1/1, sin alterar su timeout.
- Regresión nueva: 2/2, escritorio 1448×1086 y móvil 390×844 emulado; datos sintéticos y acceso E2E activado en origen aislado 127.0.0.1:3135. No es validación con autenticación normal ni en producción.
- Unitarias dirigidas de planificación y ubicación: 10/10.
- Primera completa local: 685/686. Fallo independiente demostrado de lectura de archivo CRLF en Windows en `launch access migration safety > serializes capacity and limits by client without an email timing bucket`. El índice esperado era -1 con CRLF y 10657 tras normalizar finales de línea. Se normaliza únicamente la lectura de los fixtures SQL; se mantienen sus aserciones. Dirigida posterior: 7/7. No se ejecutan migraciones ni se modifica SQL.
- Lint: sin errores, aviso previo en useAccount. i18n y tokens aprobados, advertencias heredadas conservadas.
- Completa final tras normalizar CRLF: **686/686**, 109 archivos, 105,31 s, sin omisiones ni reintentos automáticos.
- Regresiones relacionadas de navegación por los 12 meses, tareas y hábitos: **4/4**, escritorio/móvil; separadas de los 2 casos nuevos y del caso original.
- Compilación habitual Turbopack y `pnpm typecheck` aprobadas. Build local normal/E2E=0: `a5-LG9Cr-E29dVl-MCDkZ`. Node24.22.3, Next16.2.6, React19.2.6, Playwright1.62.1. Se ajustó temporalmente sólo la raíz de resolución de Turbopack para el enlace local de dependencias; configuración restaurada antes del commit.
- Intento alternativo Webpack conservado como fallido: su generador de tipos rechaza `createCheckoutHandler` exportado en checkout/route.ts. La compilación estándar Turbopack y tipos sí pasan. No se cambia checkout ni se afirma compatibilidad con ese modo alternativo.
- No se ejecuta otra integral E2E local para sumar resultados; la integral remota de la PR se registrará por separado. Hasta entonces MBV-02 continúa en revisión.

[Resultados e IDs sintéticos](evidence/year-navigation-2026-12-04/results.json). En ambos tamaños: 2 planes anteriores + 1 nuevo = 3 tras guardar = 3 tras recargar. Los dos anteriores son idénticos; el nuevo conserva ID, periodo 2027-03 y contenido, sin duplicados.

[Captura escritorio](evidence/year-navigation-2026-12-04/desktop.png) · [Captura móvil](evidence/year-navigation-2026-12-04/mobile.png). Capturas completas sin retoques; la barra de herramientas de Next aparece por ser una ejecución de desarrollo. No hubo cambio de diseño.

Los intentos completos históricos (184/0/24 local optimizado y 183/1/24 remoto) siguen separados. Los resultados dirigidos no convierten la corrida remota anterior en aprobada.

## Comprobación breve y límites

En la candidata de revisión: Mi guía → Mi año → cambiar a otro año → abrir inmediatamente un mes vacío → escribir una intención → Guardar plan → recargar. Debe conservarse el mismo plan una vez. Repetir en móvil. No utilizar planes personales para esta comprobación.

Safari/iPhone físico, el piloto y la aprobación de publicación permanecen pendientes. No se enviaron invitaciones, correos ni se modificaron cobros, Supabase o datos personales/LIM01. La evidencia de autenticación normal, aislamiento y respaldo registrada por el trabajo anterior se reutiliza sin atribuirla a esta corrección.
