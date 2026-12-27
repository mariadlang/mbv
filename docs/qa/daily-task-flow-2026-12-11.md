# Captura y estado único — 11 de diciembre de 2026

Base: candidata `60a3e57c34b4a7e520d861e9afda4381d88320ea`, PR 5. Rama `fix/daily-task-flow-2026-12-11`. No se fusiona ni publica en producción.

## Resultado

- La captura rápida conserva el formulario de solo título. «Ver» abre Mis listas para un pendiente sin fecha, o la agenda del día elegido para uno fechado. El enlace incluye el ID y enfoca el registro, también cuando la captura se hace dentro de Mis listas.
- Una tarea enlazada es el registro de ejecución. Mis listas refleja su título, fecha y estado. Completar/reabrir desde cualquiera de los dos lados actualiza ambos en la misma escritura del repositorio. Las discrepancias históricas se muestran usando la tarea enlazada; no se ejecuta una migración ni se modifica almacenamiento al renderizar.
- Programar de nuevo reutiliza el ID existente. Editar desde la semana mantiene el vínculo y actualiza la lista. Mover un registro completado no lo reabre. Una tarea enlazada que vuelve a quedar sin fecha no aparece duplicada en la captura sin clasificar. Eliminar una tarea desvincula el elemento de lista, conservándolo para una futura programación.

Se conserva la arquitectura feature → usePlanner → plannerService → repository, las categorías de lista y los campos opcionales. Sin cambios de marca, accesos, configuración remota o sincronización entre dispositivos.

## Validación

Entorno aislado Linux, Node 24.24.0, pnpm 11.25.0. Datos sintéticos en localhost, IndexedDB real y acceso de pruebas E2E; no autenticación normal ni datos productivos. Chromium Headless Shell 134.0.6998.35, Playwright del proyecto 1.62.1. Proyectos desktop (1280×720) y mobile (Pixel 7 emulado), zona America/Bogota.

- Suite completa: **693/693 unitarias**, 110 archivos.
- **10/10 E2E**, 0 omitidas, 0 reintentos: seis casos nuevos (sin fecha y regreso con reloj avanzado un día; lista → Hoy → semana; captura fechada y foco) más cuatro regresiones existentes de primera acción y tareas/hábitos. La corrida final duró 1,1 minutos. Las aserciones verifican IDs, recarga, fecha, estado y ausencia de duplicados.
- Lint sin errores; conserva un aviso previo en useAccount.tsx. Tipos y build Turbopack aprobados. Auditorías i18n y tokens aprobadas; i18n conserva el aviso de claves sin uso literal detectable.
- No se repitió la suite E2E completa histórica. La evidencia anterior de la PR 5 mantiene su alcance propio.

## Intentos y límites

La primera ejecución unitaria dirigida dio 6 aprobadas y 2 fallidas por usar un matcher de pruebas no instalado (`toHaveValue`); se corrigió la aserción al valor del input antes de ejecutar la completa.

La descarga del Chromium requerido por Playwright 1.62.1 devolvió HTTP 403. El enlace de Chromium del sistema apuntaba a un binario ausente. Se descargó Headless Shell 134 mediante Playwright 1.51.1 en la caché externa, sin cambiar dependencias del proyecto. El ejecutor de pruebas siguió siendo el del proyecto; un config local temporal seleccionó ese ejecutable.

Primera corrida E2E: 4 aprobadas, 2 fallidas por timeout del selector getByLabel exacto «Destino». La captura y el árbol accesible mostraban el combobox «Destino»; se seleccionó por rol/nombre, sin cambiar el producto ni aumentar timeout. La ejecución final de diez casos pasó por completo. El resultado inicial no se presenta como aprobado.

El regreso al día siguiente se simuló con el reloj del navegador y recarga, en el mismo almacenamiento. No demuestra uso espontáneo de una persona nueva ni una espera real de 24 horas. Safari/iPhone físico, cuenta normal y aceptación de María continúan pendientes en MBV-19/MBV-12. No hay promesa de sincronización multidispositivo.

## Reproducción

`pnpm test`, `pnpm lint`, `pnpm typecheck`, `pnpm audit:i18n`, `pnpm audit:design-tokens`, `pnpm build`.

Con el navegador de Playwright instalado: `pnpm exec playwright test e2e/daily-task-flow.spec.ts`.

La verificación final añadió `e2e/app.spec.ts` y filtró los títulos `onboarding creates a real first action` y `creates and completes a task, then creates and records a habit`, además de los tres títulos nuevos. La configuración local temporal sólo cambió executablePath y workers=2; no se versiona.

Documentación actualizada: HISTORIAL.md y ESTADO_ACTUAL.md. Trabajo preparado en rama para revisión; sin merge, despliegue productivo ni cierre de aceptación física.
