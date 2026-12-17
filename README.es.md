<p align="center"><img src=".claude-plugin/icon.png" width="112" alt="skillwake"></p>

# skillwake

**Instala todos los plugins, skills y agentes de Claude Code que quieras. Carga solo los que necesita cada proyecto.**

[![test](https://github.com/BlackModerm10/skillwake/actions/workflows/test.yml/badge.svg)](https://github.com/BlackModerm10/skillwake/actions/workflows/test.yml) · MIT · Node 18+ · sin dependencias · Windows, macOS, Linux · [English](README.md)

## Por qué

Cada plugin, skill o agente activo mete su descripción en el contexto de **todas** las sesiones, lo uses o no. Medido en una instalación real:

| Instalado | Coste fijo por sesión |
|---|---|
| Kit de Shopify | unas 2.600 tokens, aunque estés programando en Rust |
| Kit de revisión de PR | unas 1.600 tokens |
| 51 skills en el listado | unas 6.000 tokens; unas 970 eran de plugins que no se usaron en 6 sesiones |

Con skillwake, el mismo conjunto de 21 plugins instalados cuesta **unas 2.900 tokens en vez de 7.600 en un proyecto de Rust (−62 %)**. Un tema de Shopify conserva el kit de Shopify, porque ahí sí hace falta.

Sin skillwake pagas por todo, siempre. Además, cuando el listado supera su presupuesto (más o menos el 1 % del contexto), Claude Code empieza a quitar descripciones de skills. Y con demasiadas opciones, Claude elige peor la herramienta.

skillwake convierte tu colección en una **biblioteca**: todo duerme y cada proyecto despierta solo sus herramientas.

## Qué hace

| | |
|---|---|
| 🔎 **Detecta el proyecto** | En la primera sesión en una carpeta reconoce el tipo de proyecto (26 perfiles): `Cargo.toml` → rust, `layout/theme.liquid` → shopify, `wp-config.php` → wordpress… Luego activa los plugins, skills y agentes de ese perfil **solo en ese proyecto**. |
| 👀 **Te dice qué hay activo** | Cada sesión empieza diciendo qué perfiles están activos. En la terminal sale como mensaje del hook. La app de escritorio no muestra esos mensajes, así que ahí Claude lo dice en una línea de su primera respuesta. |
| 💡 **Entiende lo que pide tu mensaje** | Si en un repo de Rust escribes "arregla el carrito de Shopify", Claude sabe que el perfil `shopify` está dormido y te ofrece despertarlo. Nunca activa nada por su cuenta. Funciona con palabras clave en local: sin red, en unos 0,1 s. |
| 🎛️ **Te deja cambiar cualquier cosa** | Activa o desactiva cualquier perfil, plugin, skill o agente en el proyecto actual y luego usa `/reload-plugins`. Sin reiniciar. |
| 🩺 **Mide, no adivina** | `doctor` lee los transcripts de Claude Code. Te muestra qué cargó de verdad la última sesión, qué inyectaron los hooks de otros plugins, qué usaste en las últimas 20 sesiones y qué ocupó contexto sin usarse. |
| 🧹 **Deshace limpio** | Recuerda cada clave que escribió. `reset`, `library --undo` y `uninstall` lo dejan todo exactamente como estaba. |

## Instalación

Necesita **Node.js 18 o superior en el PATH**, porque los hooks ejecutan `node`. Compruébalo con `node -v`. El instalador nativo de Claude Code no trae Node.

En Claude Code:

```
/plugin marketplace add BlackModerm10/skillwake
/plugin install skillwake@skillwake
```

Después, una sola vez, pídele a Claude:

> skillwake: duerme mi biblioteca

Claude ejecutará `library`. Primero hace una copia de seguridad de `~/.claude/settings.json`. Después **desactiva a nivel de usuario** todo plugin, skill o agente que pertenezca a algún perfil, y a partir de ahí cada proyecto despierta solo lo suyo. Hay dos excepciones:
- Los plugins que solo traen LSP siguen activos: no cuestan contexto, así que apagarlos no ahorra nada. Los MCP sí cuestan, porque su servidor añade instrucciones y herramientas.
- Tu `base` también sigue activa.

Abre cualquier proyecto. En la primera sesión, skillwake lo detecta, aplica su perfil y te avisa. Ejecuta `/reload-plugins` una vez, o empieza ahí la siguiente sesión.

> Si no ejecutas `library`, skillwake solo añade herramientas en cada proyecto: útil, pero no ahorra contexto.

## Uso diario

Háblale a Claude: *"¿qué hay activo aquí?"*, *"desactiva chrome-devtools en este proyecto"*, *"añade el perfil design"*, *"¿qué no estoy usando?"*. La skill incluida conoce los comandos. También puedes usar el CLI directamente; el hook le pasa a Claude su ruta en cada sesión.

| Comando | Qué hace |
|---|---|
| `status [dir]` | Perfiles activos, cambios manuales, plugins, skills y agentes activos, y tokens aproximados |
| `detect [dir]` | Perfiles sugeridos para la carpeta |
| `apply <dir> <perfil>...` | Fija los perfiles del proyecto y sustituye los anteriores. Con `--shared` escribe en el `.claude/settings.json` que se sube al repo (para todo el equipo) en vez de en tu `.claude/settings.local.json` personal |
| `on <dir> <item>` / `off <dir> <item>` | Activa o desactiva en este proyecto un perfil, plugin, skill o agente de la biblioteca. Los cambios manuales se mantienen aunque vuelvas a usar `apply`. Si un plugin se llama igual que un perfil (github, stripe…), escribe `plugin:github` o `profile:github` |
| `reset [dir]` | Quita todo lo que skillwake puso en ese proyecto y deja los valores que tenías antes. Además, deja de detectarlo automáticamente hasta que vuelvas a usar `apply` u `on`. Con `--all`, lo hace en todos los proyectos configurados |
| `list` | Proyectos que skillwake ha configurado |
| `doctor [dir]` | Contexto real de la última sesión, uso, lo que no se usa, y settings o perfiles rotos |
| `profiles` | Perfiles disponibles y qué despierta cada uno |
| `library` / `library --undo` | Duerme a nivel de usuario lo que pertenece a perfiles, o restaura exactamente lo que había antes |
| `uninstall` | Hace `reset --all` y `library --undo`, y apaga la detección automática. Después, ejecuta `/plugin uninstall skillwake@skillwake` |

Añade `--dry-run` a cualquier comando que modifique ficheros para ver el plan sin tocar nada.

### Ejemplo de `doctor`

```
✔ settings, perfiles y estado correctos
Última sesión (real): 51 skills en el listado ≈ 5989 tokens
  El hook SessionStart:startup inyectó ≈ 1242 tokens
Usado en las últimas 6 sesiones: agent:web-fetch×18, autocompact×3
Nunca usado, de plugins, apaga el plugin: off <dir> <plugin> (≈ 967 tokens): diagram-design, ponytail, impeccable, last30days
Nunca usado, integradas / gestionadas: skillwake no puede cambiarlas (≈ 4761 tokens): dataviz, code-review, …
```

## Perfiles

Incluidos ([profiles/default.json](profiles/default.json)):
- **Web:** web, react, shopify, wordpress, laravel
- **Móvil:** mobile-expo, ios, android
- **Lenguajes:** rust, python, go, java, cpp, dotnet, lua, ruby
- **Plataformas:** windows, supabase, firebase, prisma, stripe, terraform, cloudflare, github
- **Por tarea:** design, research

Casi todos usan plugins del directorio oficial de Anthropic. Si a un perfil le falta algo por instalar, skillwake lo omite y te lo lista para que sepas qué instalar.

Puedes crear perfiles propios, o sustituir uno incluido, en `~/.claude/skillwake/profiles.json`:

```json
{
  "base": { "plugins": ["superpowers"], "skills": [], "agents": [] },
  "profiles": {
    "web": {
      "description": "Mi stack web",
      "detect": ["index.html", "**/*.astro", { "file": "package.json", "contains": "\"astro\"" }],
      "keywords": ["página web", "landing page"],
      "includes": [],
      "plugins": ["chrome-devtools-mcp", "frontend-design"],
      "skills": ["mi-checklist-web"],
      "agents": ["frontend-developer"]
    }
  }
}
```

| Clave | Significado |
|---|---|
| `base` | Siempre activo en todas partes. `library` nunca lo duerme |
| `detect` | Cualquier coincidencia despierta el perfil. Acepta: un nombre de archivo o carpeta, `dir/nombre`, comodines `*`, `*/sub/archivo` (cualquier subcarpeta directa), `**/` al principio para buscar en subcarpetas (hasta 5 niveles; se saltan `node_modules`, `target`, `.git`, `dist`, `build`, `vendor`…) o `{ "file": …, "contains": … }` |
| `keywords` | Palabras completas del mensaje (sin importar mayúsculas) que sugieren este perfil mientras está dormido. Cada perfil se sugiere como mucho una vez por sesión |
| `includes` | Otros perfiles que se añaden con este (por ejemplo, shopify incluye web). Si se detectan los dos, solo se lista el que incluye al otro |
| `plugins` | Nombres de plugin. Vale cualquier marketplace |
| `skills` | Skills sueltas de `~/.claude/skills`. Se activan y desactivan con `skillOverrides` |
| `agents` | Ficheros `.md` de la biblioteca de agentes `~/.claude/skillwake/agents/`. Se copian a `.claude/agents/` del proyecto |

Un perfil tuyo con el mismo nombre sustituye al incluido. `doctor` te avisa de estos errores:
- claves desconocidas;
- un texto donde va una lista;
- un perfil incluido que no existe;
- un `profiles.json` que no es JSON válido.

Si ese fichero está roto, los perfiles incluidos siguen funcionando.

Opciones en `~/.claude/skillwake/config.json`:

```json
{ "auto": true, "announce": true, "lang": "es", "agentsLibrary": "~/.claude/skillwake/agents" }
```

- `auto`: detectar y aplicar en la primera sesión de un proyecto.
- `announce`: Claude dice en su primera respuesta qué perfiles están activos.
- `lang`: `en` o `es`.
- `agentsLibrary`: dónde está la biblioteca de agentes.

## Cómo funciona

Solo usa ajustes documentados de Claude Code. No parchea nada ni depende de detalles internos.

```
~/.claude/settings.json                 nivel usuario: lo de la biblioteca en false / "off"
<proyecto>/.claude/settings.local.json  por proyecto, personal: lo del perfil en true / "on"
<proyecto>/.claude/settings.json        por proyecto, compartido (solo con --shared)
<proyecto>/.claude/agents/*.md          agentes copiados de la biblioteca
<proyecto>/.claude/skillwake.json       lo que skillwake escribió aquí (para deshacerlo)
~/.claude/skillwake/                    profiles.json, config.json, agents/, library.json, backups/, projects/, paused/, hints/
```

1. **Los plugins** se activan y desactivan con `enabledPlugins`. El valor del proyecto manda sobre el del usuario, en los dos sentidos.
2. **Las skills sueltas** se activan y desactivan con `skillOverrides` (`"on"` / `"off"`).
3. **Los agentes** son ficheros. La biblioteca los saca de `~/.claude/agents` y cada proyecto recibe su copia.
4. **Un hook `SessionStart`** ejecuta `node skillwake.mjs hook`. Los dos hooks usan la forma exec, sin shell, así que funcionan igual en Git Bash, PowerShell y sh:
   - En un proyecto que aún no tiene estado, si `auto` está activado, detecta el tipo y aplica el perfil.
   - Luego informa de los perfiles activos: `systemMessage` para ti y `additionalContext` para Claude.
   - En tu carpeta personal y en carpetas que no reconoce, no dice nada.
5. **Un hook `UserPromptSubmit`** ejecuta `skillwake.mjs prompt-hook`. Si una palabra del mensaje coincide con las `keywords` de un perfil dormido, añade una pista de una línea para Claude.
6. **Los plugins se cargan al empezar la sesión.** Un cambio se aplica con `/reload-plugins` o en la sesión siguiente. Los cambios de skills se aplican al momento.

### Seguridad

- Solo escribe sus propias claves y anota el valor que tenía cada una, así que deshacer devuelve exactamente lo que tenías. Nunca toca tus permisos, hooks, env ni otros plugins (hay tests que lo comprueban).
- Si un settings no es JSON válido (comentarios, coma final), se detiene con un error claro y no reescribe nada. Si pasa dentro de un hook, te avisa en una línea y la sesión sigue.
- Las escrituras son atómicas: primero un fichero temporal y después se renombra.
- Antes de `library`, guarda una copia de seguridad de `~/.claude/settings.json` (conserva las 10 últimas). También anota el valor que tenía cada clave, así que `--undo` restaura ese valor exacto en lugar de adivinarlo.
- Nunca sobrescribe un agente que no creó.
- Sus ficheros personales (`settings.local.json`, `skillwake.json`, agentes copiados) van al `info/exclude` del repositorio, también desde una subcarpeta, un worktree o un submódulo: nunca se suben al repo y tu `.gitignore` no cambia.
- Se niega a configurar tu carpeta personal.
- No usa la red, no tiene telemetría ni dependencias. `doctor` lee los transcripts en local y solo muestra un resumen; no los guarda ni los envía.

## Límites

- **Las skills de un plugin van con su plugin.** `skillOverrides` no afecta a las skills que vienen de un plugin de marketplace, así que se activan y desactivan junto con su plugin.
- **Skills integradas o gestionadas** (como `anthropic-skills:*`): no se pueden apagar. `doctor` las lista aparte.
- **Servidores MCP de nivel usuario** (`claude mcp add --scope user`): no los gestiona. Los MCP que vienen dentro de un plugin se activan y desactivan con su plugin.
- **Ajustes → Plugins de la app de escritorio solo muestra el estado global.** Un plugin que skillwake activó en un proyecto sale ahí como "Desactivado". El estado real lo ves con `status` o `/plugin` dentro del proyecto.
- **Costes:** `status` los estima a partir de las descripciones (caracteres / 4). `doctor` mide la última sesión real, pero no cuenta los esquemas de las herramientas MCP.

## Preguntas frecuentes

**¿Funciona con plugins de cualquier marketplace?** Sí. Los perfiles nombran el plugin sin la parte `@marketplace`.

**Quiero que mi equipo tenga las mismas herramientas.** Usa `apply <dir> <perfil> --shared` y sube `.claude/settings.json` al repo. Tus compañeros recibirán los plugins aunque no tengan skillwake.

**Quité skillwake y un proyecto sigue con plugins activados.** Ejecuta `uninstall` antes de `/plugin uninstall`. Si ya lo quitaste, borra las entradas que aparecen en el `.claude/skillwake.json` de ese proyecto.

**Algo no cuadra.** Ejecuta `doctor`. Para ver qué haría un comando sin tocar nada, añade `--dry-run`.

## Desarrollo

```
npm test        # 43 tests con node:test, sin dependencias
claude plugin validate .
```

La CI ejecuta los tests con Node 18, 20, 22 y 24 en Linux, Node 18 en Windows y Node 24 en macOS. Más detalles en [CONTRIBUTING.md](CONTRIBUTING.md). La contribución más útil son perfiles para más stacks.

## Licencia

[MIT](LICENSE)
