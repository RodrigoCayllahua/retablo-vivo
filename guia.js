// Guía con inteligencia artificial ("Pregúntale al retablo").
// Solo se activa si el servidor tiene la variable de entorno ANTHROPIC_API_KEY.
// La clave NUNCA se envía al navegador: el celular habla con nuestro backend
// y el backend habla con la API de Anthropic.
import Anthropic from '@anthropic-ai/sdk';

export const guiaActiva = Boolean(process.env.ANTHROPIC_API_KEY);
const client = guiaActiva ? new Anthropic() : null;

const SISTEMA = `Eres el guía de "Retablo Vivo", un retablo ayacuchano de Huamanga (Perú) que cobra vida con realidad aumentada.
Respondes preguntas de compradores y turistas sobre la escena del retablo, su historia, sus personajes, su música y la tradición del retablo ayacuchano.
Reglas:
- Responde en español sencillo y cálido, en 2 a 4 oraciones como máximo.
- Si no sabes un dato con seguridad, dilo y no lo inventes.
- Si la pregunta no tiene relación con el retablo, Ayacucho o su cultura, invita amablemente a preguntar sobre la escena.`;

export async function preguntarGuia(escena, pregunta, historial = []) {
  const mensajes = [
    ...historial.slice(-6).map((m) => ({ role: m.rol === 'guia' ? 'assistant' : 'user', content: String(m.texto).slice(0, 800) })),
    { role: 'user', content: pregunta.slice(0, 500) },
  ];
  // La conversación debe empezar con un mensaje del usuario.
  while (mensajes.length && mensajes[0].role !== 'user') mensajes.shift();

  const response = await client.beta.messages.create({
    model: 'claude-opus-5-5',
    max_tokens: 1024,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low' },
    system: `${SISTEMA}\n\nEscena actual: ${escena.nombre}.\nDescripción: ${escena.descripcion}\nMúsica: ${escena.musica}.\nNarración oficial: ${escena.narracion}`,
    messages: mensajes,
  });

  if (response.stop_reason === 'refusal') {
    return 'Prefiero no responder esa pregunta. ¿Quieres saber algo sobre esta escena del retablo?';
  }
  return response.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('\n')
    .trim();
}

export { Anthropic };
