import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get("authorization");
    const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : "";
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!token || !supabaseUrl || !supabaseKey) return NextResponse.json({ error: "Sessão inválida. Entre novamente no sistema." }, { status: 401 });
    const supabase = createClient(supabaseUrl, supabaseKey);
    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    if (authError || !authData.user) return NextResponse.json({ error: "Sessão expirada. Entre novamente." }, { status: 401 });

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return NextResponse.json({ error: "A análise automática ainda não está configurada. Adicione GEMINI_API_KEY nas variáveis da Vercel." }, { status: 503 });

    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.type !== "application/pdf" || file.size > 20 * 1024 * 1024) {
      return NextResponse.json({ error: "Envie um PDF válido de até 20 MB." }, { status: 400 });
    }

    const base64 = Buffer.from(await file.arrayBuffer()).toString("base64");
    const prompt = `
Analise o boletim escolar PDF anexado. Extraia somente dados que estejam efetivamente visíveis no documento.
Responda exclusivamente JSON válido no formato:
{
 "school_name": string|null,
 "school_year": number|null,
 "class_name": string|null,
 "grade_level": string|null,
 "shift": string|null,
 "periods": [{"label":string,"order":number}],
 "subjects": [{"name":string,"teacher_name":string|null}],
 "students": [{"full_name":string,"enrollment_code":string|null,"grades":[{"subject_name":string,"period_label":string,"assessment_label":string,"original_grade":number|null,"recovery_grade":number|null,"absences":number|null}]}],
 "warnings": string[]
}
Regras:
- Não invente nomes, disciplinas, turmas, períodos ou notas. Use null ou array vazio quando não localizar.
- Não confunda nota, falta, frequência, matrícula ou código.
- Notas numéricas devem estar entre 0 e 10; se houver escala diferente, não converta e registre aviso.
- Identifique recuperação separadamente da nota original.
- Se o documento não for boletim escolar ou não houver notas legíveis, retorne students vazio e explique em warnings.
- Para cada aluno, associe somente notas cuja linha/coluna seja inequívoca.
- Normalize os rótulos de períodos conforme aparecem no documento.
- Inclua todas as disciplinas e estudantes identificáveis sem duplicar linhas.
`;

    const models = ["gemini-3.8-flash", "gemini-3.5-flash"];
    let payload: any = null;
    let lastProviderError = "";
    let succeeded = false;

    // Tenta dois modelos estáveis. Erros temporários (sobrecarga/limite) recebem uma nova tentativa.
    for (const model of models) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey
            },
            body: JSON.stringify({
              model,
              input: [
                { type: "text", text: prompt },
                { type: "document", mime_type: "application/pdf", data: base64 }
              ],
              store: false,
              generation_config: { temperature: 0.1, max_output_tokens: 12000 }
            })
          });

          const responseBody = await response.json().catch(() => ({}));
          if (response.ok) {
            payload = responseBody;
            succeeded = true;
            break;
          }

          lastProviderError = responseBody?.error?.message || responseBody?.message || `Gemini HTTP ${response.status}`;
          const temporary = response.status === 429 || response.status === 500 || response.status === 502 || response.status === 503 || response.status === 504;
          if (!temporary) break;
        } catch (error) {
          lastProviderError = error instanceof Error ? error.message : "Falha de comunicação com o Gemini.";
        }

        if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 900));
      }
      if (succeeded) break;
    }

    if (!succeeded) {
      return NextResponse.json({
        error: "O serviço de IA está temporariamente indisponível ou sobrecarregado. O sistema tentou novamente e acionou um modelo alternativo, mas não recebeu resposta. Aguarde alguns minutos e tente novamente.",
        providerMessage: lastProviderError
      }, { status: 503 });
    }
    const raw = (payload?.steps || [])
      .filter((step: {type?: string}) => step.type === "model_output")
      .flatMap((step: {content?: Array<{type?: string;text?: string}>}) => step.content || [])
      .filter((part: {type?: string}) => part.type === "text")
      .map((part: {text?: string}) => part.text || "")
      .join("");
    if (!raw) return NextResponse.json({ error: "A IA não retornou dados para análise." }, { status: 422 });
    let extracted;
    try { extracted = JSON.parse(raw); } catch { return NextResponse.json({ error: "A resposta da IA não veio em formato válido. Tente novamente com um PDF mais legível." }, { status: 422 }); }
    if (!extracted || typeof extracted !== "object" || !Array.isArray(extracted.students) || !Array.isArray(extracted.subjects)) {
      return NextResponse.json({ error: "A estrutura extraída não passou na validação." }, { status: 422 });
    }
    return NextResponse.json({ extracted, fileName: file.name });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Erro inesperado ao analisar o PDF." }, { status: 500 });
  }
}
