# Recordatorios dentro de Helen

Todo lo tuyo vive en tu cuenta de Recordatorios. Helen lee y escribe ahí, así que lo que le dices sale en la app, y al revés.

## Abrirlo sin salir

En **Control → Recordatorios** o tocando el pie de una tarjeta suya. Se abre encima de Helen, ya con tu sesión y en el sitio justo: hoy, el gimnasio, tu peso o una lista. Al cerrarlo, Helen se pone al día.

Para eso Helen le da a la app un pase que caduca en un minuto y solo sirve para entrar. Tu sesión no viaja en la dirección. Si tu Recordatorios es una versión de antes, se abre en otra pestaña.

## Gimnasio

| Dices | Queda |
|---|---|
| «Press banca, 3 de 10 con 60» | Tres series en ese ejercicio de tu rutina |
| «Lo mismo que la última vez en sentadilla» | Las mismas series |
| «Ya he hecho el gimnasio» | El día que tocaba, entero |
| «No, eran 65» | Cambia lo que acabas de decir |
| «¿Qué me toca en el gym?» | El día, con los pesos de la última vez |
| «¿Cómo voy en press banca?» | De dónde vienes, la última vez y tu mejor marca |

Lo que no está en tu rutina se apunta en «Qué he hecho».

## Peso, medidas y ánimo

«Peso 74 con 3», «mi cintura, 82», «hoy estoy cansado, he dormido poco». Una entrada al día de cada cosa, la misma que enseñan las pantallas de la app. Helen dice la cifra y lo que ha cambiado, nunca si está bien o mal.

## Series, películas y libros

| Dices | Queda |
|---|---|
| «Quiero ver Dune», «Ane me ha recomendado The Bear» | Por ver, con quién te la recomendó |
| «Voy por el 5 de la segunda de Severance» | T2 E5 |
| «He visto dos capítulos más» | T2 E7 |
| «Voy por la página 120 de Sapiens» | Pág. 120 |
| «He acabado Sapiens, un 4» | Leído, con cuatro estrellas y la fecha |
| «¿Por dónde iba en Severance?», «¿qué pelis tengo pendientes?» | Te lo dice al momento, sin gastar modelo |

Va a la «Biblioteca de vida» de la app o, si tienes una lista solo para eso, a esa.

## Lo que habláis

Cada mensaje se guarda en el diario de tu cuenta: solo las palabras, sin tarjetas ni archivos. Por eso puedes preguntar «¿en qué quedé con Iker?» o «¿cuándo fui al dentista por última vez?» meses después. Helen busca a la vez en lo hablado, las tareas, las citas, las comidas, las cuentas, los cuadernos y los contactos.

No se guarda nada que parezca una contraseña, un código o una tarjeta, ni los mensajes de alrededor.

## Para quien despliega

- `RECORDATORIOS_URL` se lee **al compilar**: de ahí sale el permiso para abrir la app dentro (`frame-src`). Si la cambias, vuelve a desplegar.
- La app tiene que tener `/api/journal` (el diario) y `/api/auth/handoff` (el pase). Sin ellos todo lo demás funciona igual: el peso y la memoria larga dicen que no pueden, y la app se abre fuera.
