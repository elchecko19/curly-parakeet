# Credenciales · App de identificación y acceso

Aplicación web sin dependencias externas para emitir, controlar y verificar
credenciales digitales, con bóveda de contraseñas cifrada y bitácora de
verificaciones. El backend es un servidor Node.js (solo librería estándar) y el
frontend es HTML, CSS y JavaScript servidos por el mismo proceso.

## Módulos

- **Credenciales de identificación** — empleados, visitantes, contratistas y
  proveedores, con vigencia, estado (activa/revocada) y código único.
- **Emisión y verificación** — cada credencial tiene un token y un código QR que
  abre una página pública de verificación. Cada escaneo queda registrado con
  fecha, resultado y origen.
- **Bóveda de contraseñas** — accesos por servicio y usuario, guardados cifrados
  con AES-256-GCM. El panel solo entrega la contraseña cuando el administrador
  pulsa «Ver» o «Copiar».

## Acceso

Solo existe un administrador. La contraseña se configura con `ADMIN_PASSWORD`
(por defecto `admin1234`, cámbiala antes de usar la app fuera de desarrollo).
La sesión vive en una cookie `HttpOnly` y dura 8 horas; tras 8 intentos fallidos
en 10 minutos el acceso se bloquea temporalmente.

## Datos y cifrado

Todo se guarda en `DATA_DIR` (por defecto `./data`):

| Archivo | Contenido |
| --- | --- |
| `credentials.json` | Credenciales emitidas (incluye token y estado) |
| `vault.json` | Entradas de la bóveda con la contraseña cifrada |
| `verifications.json` | Bitácora de verificaciones (últimas 500) |
| `.vault-key` | Clave AES generada automáticamente (permisos `0600`) |

La clave de la bóveda se toma de `VAULT_KEY` si está definida; si no, se genera
una vez y se guarda junto a los datos. Las escrituras son atómicas (archivo
temporal + `rename`) y se serializan para no perder cambios concurrentes.

## Verificación pública

El QR de cada credencial apunta a:

```
https://<tu-dominio>/verificar.html?t=<token>
```

`GET /api/verify/:token` devuelve únicamente el nombre, cargo, empresa, tipo,
código y vigencia, además del resultado (`valid`, `revoked`, `expired`,
`not_yet` o `not_found`). No expone correo, notas ni el token.

Cada credencial recibe al emitirse un **token único de identidad digital** de 32
caracteres hexadecimales (128 bits) que no cambia al editar ni al revocar la
credencial. El panel lo muestra en la tarjeta y permite copiarlo; la emisión
comprueba que no exista otro token igual.

## Ejecutar en local

```sh
PORT=3000 DATA_DIR=./data node server.js
```

No hay dependencias que instalar: `vendor/qrcode.js` es la librería MIT de
Kazuhiko Arase incluida en el repositorio.

## API

Todas las rutas salvo `/api/login`, `/api/session`, `/api/logout` y
`/api/verify/:token` requieren sesión de administrador.

| Método | Ruta | Resultado |
| --- | --- | --- |
| `POST` | `/api/login` | Inicia sesión (`{ password }`) |
| `POST` | `/api/logout` | Cierra la sesión |
| `GET` | `/api/session` | `{ authenticated }` |
| `GET` | `/api/stats` | Contadores del panel |
| `GET` / `POST` | `/api/credentials` | Lista / crea credenciales |
| `PATCH` / `DELETE` | `/api/credentials/:id` | Actualiza / elimina una credencial |
| `GET` | `/api/credentials/:id/qr.svg` | QR de verificación en SVG |
| `GET` / `POST` | `/api/vault` | Lista / crea entradas de la bóveda |
| `PATCH` / `DELETE` | `/api/vault/:id` | Actualiza / elimina una entrada |
| `POST` | `/api/vault/:id/reveal` | Devuelve la contraseña descifrada |
| `GET` | `/api/verifications` | Últimas verificaciones |
| `GET` | `/api/verify/:token` | Verificación pública de una credencial |

## Validación compartida

`validation.js` se carga en el navegador como `window.CredValidation` y en el
servidor con `require('./validation.js')`, así que las reglas de credenciales y
bóveda son idénticas en ambos lados. El servidor siempre revalida: no confía en
el cliente.

## Estructura

```
server.js          Rutas HTTP, sesión y estáticos
lib/store.js       Almacén JSON atómico y serializado
lib/auth.js        Hash scrypt y sesiones en memoria
lib/vault.js       Cifrado AES-256-GCM de la bóveda
lib/credentials.js Modelo y vigencia de credenciales
validation.js      Reglas compartidas cliente/servidor
index.html         Panel de administración
script.js          Lógica del panel
verificar.html     Página pública de verificación
verificar.js       Consulta y render de la verificación
styles.css         Estilos (panel, tarjeta, verificación, impresión)
vendor/qrcode.js   Generador de QR (MIT, Kazuhiko Arase)
```
