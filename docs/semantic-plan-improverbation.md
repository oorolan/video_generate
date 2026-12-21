# Comprensión semántica, SVG, cámara, efectos, sonido y sincronización voz/texto

Vamos a subir de profesionalismo haciendo que el pipeline trabaje desde un plan semántico compartido, no desde prompts densos que fuerzan a cada agente a adivinar su tarea.

Esta versión es propuesta de diseño, no cambio ya aplicado. El nivel de cambio real depende de cuánto quieras hacer ahora.

---

## 1. Qué queremos lograr

Que cada escena tenga:

- entidades visibles y su papel
- región de pantalla por entidad
- acción o transformación esperada
- intención de cámara con objetivo y tiempo, no solo nombre de movimiento
- eventos de efecto visual con causa
- eventos de audio con trigger
- línea hablada asociada
- regla de subtítulo alineada al audio, no al tanteo de lectura

Esto no quita creatividad. Quita interpretación paralela y deja que la creatividad se aplique sobre una base unificada.

---

## 2. El plan semántico compartido

Lo central es un objeto intermedio entre el guion y los agentes especializados.

Ejemplo:

```json
{
  "projectId": "porj-123",
  "templateId": "animated_story",
  "language": "es",
  "aspectRatio": "9:16",
  "composition": {
    "shots": [
      {
        "shotId": "s02",
        "timeSec": [3.2, 6.8],
        "purpose": "Mostrar el beneficio concreto del tema",
        "spokenText": "Está construido para tus días más ajetreados.",
        "entities": [
          {
            "id": "producto",
            "role": "hero",
            "screenRegion": "center",
            "refX": 0.5,
            "refY": 0.62
          },
          {
            "id": "entorno",
            "role": "context",
            "screenRegion": "background"
          }
        ],
        "action": {
          "subjectId": "producto",
          "type": "reveal",
          "description": "El producto rota lentamente y se ilumina al aparecer el beneficio"
        },
        "camera": {
          "intent": "enfocar al producto cuando se revela el beneficio",
          "move": "punch_in",
          "targetId": "producto",
          "startSec": 3.2,
          "endSec": 6.5,
          "strength": 0.25
        },
        "effects": [
          {
            "type": "glow",
            "cause": "beneficio_visible",
            "triggerSec": 4.0,
            "intensity": "subtle"
          }
        ],
        "audioEvents": [
          {
            "type": "soft_chime",
            "cause": "beneficio_visible",
            "triggerSec": 4.0
          }
        ],
        "captionPolicy": "phrase",
        "subtitleSource": "aligned_words"
      }
    ]
  }
}
```

No hace falta copiar todo esto para cada escena de hoy. Pero sí deja claro qué hay que añadir para que no haya ambigüedad.

---

## 3. Cambios en la planificación de escenas

La planificación actual ya intenta alinear tiempos con la voz. Eso está bien, pero aún queda mucho trabajo a medias:

- el planner debe trabajar con los beats del guion como base real, no como contexto opcional
- debe emitir, por escena/toma:
  - intención narrativa corta
  - entidades visibles explícitas
  - región de cada entidad
  - acción con sujeto claro
  - intención de cámara y sujeto de referencia
  - efeetos y cues de audio con causa
- debe dejar menos margen a “el agente decide todo desde un párrafo”

El tiempo real del audio debe entrar como fuente, no como anécdota.

Lo práctico: anotar tiempo de voz alineado y usar ese tiempo para fijar `startSec/endSec`, `triggerSec`, y las secuencias de efecto y SFX.

---

## 4. SVG con semántica, no solo buena ilustración

Lo que cambia aquí es exigir estructura editable, no solo markup visual.

Para las escenas de SVG conviene pedir:

- entidades con ID estable cuando importen
- grupos semánticos separados: sujeto, escenario, primer plano, texto
- texto separado de la ilustración
- una descripción corta de los elementos clave
- preservar esos IDs y etiquetas cuando se regenera una escena

Esto sirve para:

- validar que la escena contiene lo que el plan pidió
- regenerar una escena sin perder quién es quién
- corregir algo concreto sin volver a pintar el video entero

Si el SVG se guarda como “imagen bonita”, luego cuesta hacer dirección de escena real.

---

## 5. Cámara y efectos como eventos con motivo

Hoy hay `cameraMove`, `svgMotion`, `weather`, `visualFx`, `triggerPhrase`, `actionBeats`, etc. Eso es una buena base, pero conviene subir un nivel de intención:

- cámara: decir qué quiere enfocar y por qué, no solo qué movimiento usar
- efectos: decir qué evento los dispara, no solo que haya “efecto”
- evitar que dos efectos compitan sin razón explícita
- exigir que un efecto o SFX esté anclado a un tiempo y causa del plan, no a “donde parece bien”

En Remotion la composición ya aplica el movimiento con `interpolate`, `spring`, ruido, `椎` etc. Eso está bien. Lo que falta es que el origen de esas decisiones sea más explícito.

---

## 6. Sonido y sincronización voz/texto

Aquí hay más impacto visible que en el resto.

Conviene cerrar el loop así:

- la voz se alinea al guion aprobado
- los tiempos de los subtítulos se sacan de esa alineación
- se compara lo hablado real con lo planeado
- los cues de SFX y música van anotados en el plan con tiempo y causa
- si hay diferencia entre lo planeado y lo alineado, se marca para corrección

Esto quita la sensación de “tiempo estimado por encima” y hace que el video respire con la voz real.

---

## 7. Validación y feedback dirigido

Un plano final de control puede comparar el plan semántico con lo que genera cada agente:

- entidades faltantes
- regiones mal asignadas
- evento sin causa
- movimiento sin sujeto claro
- tiempos huérfanos o desconexos
- subtítulos desincronizados respecto al audio alineado

Lo útil es que el feedback sea dirigido:

- qué agente o etapa tiene el problema
- qué campo es el que falla
- qué acción concreta se recomienda

Así se puede regenerar la parte afectada sin reconstruir toda la película.

---

## 8. Ejemplo de antes y después

### Antes

Prompt denso con instrucciones generales de estilo y ritmo. El agente decide movimiento, efecto y keyframe desde la intuición del prompt. El tiempo de la escena se ajusta después con la voz o con tiempos estimados. Los subtítulos se derivan de esa estimación.

### Después

El plan semántico define:

- qué aparece y dónde
- qué ocurre y cuándo
- por qué hay movimiento o efecto
- dónde entra el SFX o el chime
- qué dice la voz en ese momento
- cómo se captionea sobre la alineación real

Los agentes no tienen que adivinar todo. Reciben roles claros y un timeline con eventos.

---

## 9. Qué hacer primero

Si se quiere avanzar con mínima fricción:

1. añadir un esquema mínimo de plan/timeline compartido entre el guion y el planner
2. meter entidades, región de pantalla y causa de efecto/sonido como campos explícitos
3. hacer que el loader de escenas para Remotion preserve y use estos campos
4. mover la sincronización de subtítulos a depender de la voz alineada
5. añadir una capa de validación que compare plan y salida y señale fallos dirigidos

Eso puede empezar sin tocar el render de Remotion.

---

## 10. Riesgos

- que el nuevo modelo se vuelva tan grande que los agentes vuelvan a “adivinar”
- que se exija demasiada granularidad semántica antes de tener la base estable
- que el feedback a la UI sea muy técnico y confunda al usuario
- que el pipeline de validación esté demasiado estricto para contenido real ruidoso

Conviene empezar con campos útiles y obligatorios con moderación.

---

## 11. Próximo paso concreto

Un buen siguiente corte es:

- definir el esquema mínimo del plan compartido
- escribir un ejemplo antes/después para una escena real de este proyecto
- marcar qué agente consume qué parte del plan
- señalar qué campos son obligatorios y cuáles son opcionales

Eso permite comparar sin reescribir todo el sistema.

