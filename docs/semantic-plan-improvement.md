# Plan de mejora: comprensión semántica + SVG, cámara, efectos, sonido y sincronización voz/texto

Objetivo: que el pipeline no pida “haz algo visual interesante”, sino que trabaje desde un plan semántico compartido y lo ejecute de forma más coherente y profesional.

## 1. Lo que falla ahora

- Los agentes trabajan desde prompts largos con instrucciones muy amplias.
- SVG, cámara, efectos, audio y subtítulos pueden interpretar el mismo momento de forma distinta.
- No hay registro explícito de entidades, regiones de pantalla, acciones ni eventos con tiempo.
- La sincronización de voz/escenas depende mucho de tiempos alineados o estimados, pero el plan no los usa como fuente de verdad.

## 2. Plan semántico compartido

Falta un objeto central entre el guion y los agentes especializados. Este objeto debe capturar, por toma/cena:

- su intención narrativa
- las entidades visibles y su papel
- la región de pantalla de cada entidad
- la acción o transformación esperada
- la intención de cámara, no solo el nombre del movimiento
- los eventos de efecto visual
- los eventos de audio/SFX/BGM
- la línea hablada asociada
- la política de subtítulos relacionada

Esto reemplaza la idea de “prompt denso y múltiples interpretaciones” por un registro con tiempo y estructura.

## 3. Cambios en la planificación

El planner debe:
- incluir el guion segmentado como base temporal
- abstraer las escenas en tomas o beats con tiempo real
- separar tiempo hablado, tiempo visual y tiempo de evento
- no dejar entidades ni acciones ambiguas cuando se pueda hacer explícito
- producir una lista de eventos con trigger temporal para efectos y sonido

Esto no quita creatividad, pero hace que la creatividad se aplique sobre una base fija.

## 4. SVG desde semántica, no solo imagen

Para los agentes de SVG conviene:
- pedir entidades nombradas y estables, no solo capas visuales
- pedir separación de sujetos, escenario, primer plano y texto
- pedir etiquetas/descripciones cortas en los elementos que importen
- validar que los elementos clave del plan están presentes y en la región indicada
- permitir regeneración por escena manteniendo entidades, tiempos y posición

Esto mejora la coherencia entre escenas y facilita edición o corrección dirigida.

## 5. Cámara, efectos y sonido como eventos

Conviene:
- convertir cada movimiento de cámara en intención + objetivo + tiempo + fuerza
- convertir cada efecto en “qué evento causa el efecto” y qué intensidad tiene
- convertir cada cue de audio en un evento con trigger y duración deseada
- validar que no haya efectos solapados sin razón ni movimientos sin sujeto claro

Esto quita la sensación de decoración y lo convierte en dirección de escena.

## 6. Sincronización voz/texto

La pieza más visible de profesionalismo:
- usar la voz alineada como fuente para los tiempos de subtítulos
- hacer la alineación y el guion compatibles antes de render
- marcar diferencias entre lo hablado real y lo planeado
- colocar SFX en eventos del plan, no en cortes convenientes
- mantener un loop de corrección que afecte al mismo registro, no a cada agente por separado

## 7. Validación y feedback

Debería existir una útima capa que:
- compare la escena/props generada con el plan semántico
- detecte entidades faltantes, regiones mal asignadas, eventos sin trigger o tiempos huérfanos
- devuelva feedback claro y dirigido, no mensajes muy generales
- alimente regeneration selectiva cuando se pueda, no reconstrucción total

## 8. Primer corte razonable

Si se empieza con un único plano, lo más útil es:
- definir el registro de plan/timeline
- que el planner y el agente de escenas lo consuman
- que el generador de SVG trabaje sobre él y preserve entidades
- que los cue de audio/effects vayan anotados en el mismo registro
- que los subtítulos se sigan del alineado, no de la estimación

Eso deja el pipeline más predecible y más fácil de mejorar después.

## 9. Riesgos a vigilar

- volver a prompts demasiado grandes que oculten la estructura
- exigir demasiada granularidad semántica antes de tener la base funcionando
- ensuciar el pipeline con validaciones contradictorias
- perder simplicidad para el usuario si el feedback es muy técnico

## 10. Próximo paso sugerido

Empezar por un esquema mínimo de plan compartido y un ejemplo de cómo esto cambiaría un caso de escena actual: título, guion, entidades, regiones, cámara, efecto, audio y subtítulo alineado. Eso permite comparar antes y después sin tocar todo el proyecto de golpe.
