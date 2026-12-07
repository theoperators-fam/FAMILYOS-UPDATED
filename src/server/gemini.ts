import { GoogleGenAI, Type } from '@google/genai';

export interface AskContextItem {
  ref: string;
  kind: 'Matter' | 'Decision' | 'Obligation' | 'Document' | 'Task';
  title: string;
  pageCount?: number;
  content: string;
}

export interface AskGeminiResult {
  text: string;
  sources: string[];
  readCount: number;
}

let cachedAi: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAi;
}

export async function askGeminiWithRecord(
  query: string,
  items: AskContextItem[],
  principalName: string
): Promise<AskGeminiResult> {
  if (items.length === 0) {
    return {
      text: 'No AI-readable records that your active circles allow you to view are available for this query.',
      sources: [],
      readCount: 0,
    };
  }

  const ai = getAiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const contextBlock = items
    .map(
      (item, idx) =>
        `[${idx + 1}] (${item.kind}) ${item.ref} — ${item.title}${
          item.pageCount ? ` (${item.pageCount} page${item.pageCount === 1 ? '' : 's'})` : ''
        }\n${item.content}`
    )
    .join('\n\n---\n\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Authorized workspace records:\n${contextBlock}\n\nQuestion from authorized member:\n${query}`,
    config: {
      systemInstruction:
        `You are the constrained read-only record analyst for a private family office workspace. ` +
        `Answer strictly and exclusively from the provided authorized workspace records. ` +
        `Never invent facts, balances, dates, or participants. ` +
        `If the records do not answer the question, state clearly that no visible record answers it. ` +
        `You can never approve, sign, pay, transfer, close, or change any record; any authority decision belongs to ${principalName}. ` +
        `Cite exact document names with page numbers when quoting documents (e.g. "Sale_agreement.pdf, p. 2") or exact record IDs (e.g. "M-0001", "D-001"). ` +
        `Keep the answer concise and factual.`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          answer: {
            type: Type.STRING,
            description: 'Concise factual answer grounded strictly in the provided records.',
          },
          citations: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Cited sources formatted with record ID or Document name and page (e.g. "Charter.pdf (p. 1)").',
          },
        },
        required: ['answer', 'citations'],
      },
    },
  });

  const raw = (response.text ?? '{}').trim();
  const parsed = JSON.parse(raw) as { answer?: string; citations?: string[] };
  return {
    text: parsed.answer || 'No matching information found in visible records.',
    sources: Array.isArray(parsed.citations) ? parsed.citations.slice(0, 8) : [],
    readCount: items.length,
  };
}
