---
title: Elementos del guion
summary: Las piezas básicas de un guion y las teclas que te permiten pasar de una a otra mientras escribes.
category: Escribir tu guion
order: 310
---

Cada línea de un guion es un **elemento**: un encabezado de escena, una acción, un nombre de personaje, etc. Scenarly da formato a cada uno automáticamente, así que solo tienes que elegir qué tipo de línea es y escribir.

## Los elementos

| Elemento | Para qué se usa | Atajo |
| --- | --- | --- |
| **Encabezado de escena** | Dónde y cuándo transcurre una escena: `INT. COCINA - NOCHE` | Alt+S (Option+S en Mac) |
| **Acción** | Lo que vemos y oímos | ⌘2 / Ctrl+2 |
| **Personaje** | El nombre de quien habla | ⌘3 / Ctrl+3 |
| **Diálogo** | Lo que dice | ⌘4 / Ctrl+4 |
| **Paréntesis** | Una breve acotación dentro del diálogo: `(susurrando)` | ⌘5 / Ctrl+5 |
| **Transición** | Un corte entre escenas: `CORTE A:` | ⌘6 / Ctrl+6 |
| **Sección** | Un encabezado para organizar el guion en actos o secuencias | ⌘7 / Ctrl+7 |
| **Nota** | Una nota para ti. Queda fuera al exportar salvo que elijas incluir notas. | ⌘8 / Ctrl+8 |

Puedes cambiar cualquier atajo. Consulta [Personalizar los atajos de teclado](/help/keyboard-shortcuts).

Para cambiar el elemento de la línea actual, usa un atajo o elige uno en el **menú de elementos** de la barra superior (en móvil o tableta, en la barra de formato sobre el teclado).

## Enter y Tab

**Enter** al final de una línea inicia el siguiente elemento que con mayor probabilidad vas a necesitar:

| Después de | Enter inicia |
| --- | --- |
| Personaje | Diálogo |
| Paréntesis | Diálogo |
| Cualquier otro | Acción |

Pulsar Enter **en medio de un diálogo** lo divide en dos intervenciones y repite el nombre del personaje encima de la segunda, listo para intercalar una interrupción.

**Tab** cambia la línea actual entre elementos relacionados:

| En | Tab lo convierte en |
| --- | --- |
| Acción | Personaje |
| Personaje | Acción |
| Diálogo | Paréntesis |
| Paréntesis | Diálogo |

## Deja que Scenarly reconozca lo que escribes

- **Encabezados de escena**: en una línea de Acción, escribe `INT.` o `EXT.` seguido de un espacio y la línea se convertirá en un Encabezado de escena.
- **Nombres de personaje**: en una línea de Acción, escribe un nombre en mayúsculas seguido de un espacio (`MARIA `) y la línea se convertirá en Personaje.
- **Sugerencias**: en una línea de Personaje, Scenarly sugiere los nombres que ya están en tu guion. En un encabezado de escena, después de `INT.` o `EXT.`, sugiere las localizaciones que ya has usado.

## Atajos de Fountain

Si conoces el formato Fountain, sus prefijos también funcionan. Escribe uno al principio de una línea:

| Escribe | Para obtener |
| --- | --- |
| `.` | Encabezado de escena |
| `@` | Personaje |
| `!` | Acción |
| `>` | Transición |
| `#` | Sección |
| `[[` | Nota |

El prefijo desaparece en cuanto cambia el tipo de línea.

## Doble diálogo

Para que dos personajes hablen a la vez, uno junto al otro, escribe sus dos intervenciones una tras otra. Después, haz clic derecho sobre el nombre del **primer** personaje y elige **Crear doble diálogo**.
