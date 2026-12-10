import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { PDFDocument } from "pdf-lib";

export const runtime = "nodejs";
export const maxDuration = 60;

type Extracted = {
  school_name?: string | null;
  school_year?: number | null;
  class_name?: string | null;
  grade_level?: string | null;
  shift?: string | null;
  periods: Array<{ label: string; order: number }>;
  subjects: Array<{ name: string; teacher_name?: string | null }>;
  students: Array<{
    full_name: string;
    enrollment_code?: string | null;
    grades: Array<{
      subject_name: string;
      period_label: string;
      assessment_label: string;
      original_grade?: number | null;
      recovery_grade?: number | null;
      absences?: number | null;
    }>;
  }>;
  warnings: string[];
};

const normalize = (value: unknown) => String(value ?? "")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, " ").trim();

function parseModelJson(payload: any): Extracted {
  const outputParts = (payload?.steps || [])
    .filter((step: any) => step.type === "model_output")
    .flatMap((step: any) => step.content || [])
    .filter((part: any) => part.type === "text")
    .map((part: any) => part.text || "");
  const raw = [
    ...outputParts,
    typeof payload?.output_text === "string" ? payload.output_text : "",
    ...(Array.isArray(payload?.output)
      ? payload.output.filter((item: any) => item?.type === "text").map((item: any) => item.text || "")
      : [])
  ].filter(Boolean).join("\n").trim();
  if (!raw) throw new Error("A IA não retornou texto.");
  const cleaned = raw.replace(/^\uFEFF/, "").replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  const candidate = firstBrace >= 0 && lastBrace > firstBrace
    ? cleaned.slice(firstBrace, lastBrace + 1) : cleaned;
  const result = JSON.parse(candidate);
  if (!result || !Array.isArray(result.students) || !Array.isArray(result.subjects)) {
    throw new Error("A estrutura devolvida pela IA é inválida.");
  }
  return {
    ...result,
    periods: Array.isArray(result.periods) ? result.periods : [],
    subjects: result.subjects,
    students: result.students,
    warnings: Array.isArray(result.warnings) ? result.warnings : []
  };
}

async function analyzeChunk(apiKey: string, pdfBytes: Uint8Array, firstPage: number, lastPage: number): Promise<Extracted> {
  const document = await PDFDocument.load(pdfBytes);
  const chunk = await PDFDocument.create();
  const pageIndices = Array.from({ length: lastPage - firstPage + 1 }, (_, index) => firstPage + index);
  const copied = await chunk.copyPages(document, pageIndices);
  copied.forEach(page => chunk.addPage(page));
  const chunkBytes = await chunk.save();
  const base64 = Buffer.from(chunkBytes).toString("base64");
  const prompt = `
Você está analisando um TRECHO de um boletim escolar. Este arquivo contém somente as páginas originais ${firstPage + 1} a ${lastPage + 1}.
Extraia TODOS os alunos, disciplinas, professores, períodos, notas, recuperações e faltas visíveis NESTAS PÁGINAS. Não limite a quantidade de alunos: se houver 40, retorne os 40. Percorra todas as linhas da tabela até o final de cada página.
Responda exclusivamente JSON válido:
{
 "school_name": string|null, "school_year": number|null, "class_name": string|null,
 "grade_level": string|null, "shift": string|null,
 "periods": [{"label":string,"order":number}],
 "subjects": [{"name":string,"teacher_name":string|null}],
 "students": [{"full_name":string,"enrollment_code":string|null,"grades":[{"subject_name":string,"period_label":string,"assessment_label":string,"original_grade":number|null,"recovery_grade":number|null,"absences":number|null}]}],
 "warnings": string[]
}
Regras:
- Não invente dados. Se um nome ou valor estiver ilegível, não o adivinhe e registre aviso.
- Inclua todos os alunos legíveis deste trecho, inclusive os que aparecem no fim da tabela/página.
- Associe notas somente quando linha e coluna forem inequívocas.
- Não confunda matrícula, nota, falta, média ou frequência.
- Notas devem ficar entre 0 e 10; não converta outras escalas.
- Mantenha nota original e recuperação em campos separados.
- Se o mesmo aluno aparecer em mais de uma página deste trecho, una as notas sem duplicar o aluno.
- Não inclua dados de páginas que não estejam neste trecho.
`;
  const models = ["gemini-3.8-flash", "gemini-3.5-flash"];
  let lastError = "";
  for (const model of models) {
    for (let attempt = 0; attempt < 1; attempt++) {
      try {
        const response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            model,
            input: [
              { type: "text", text: prompt },
              { type: "document", mime_type: "application/pdf", data: base64 }
            ],
            store: false,
            generation_config: { temperature: 0.1, max_output_tokens: 12000 }
          }),
          signal: AbortSignal.timeout(25000)
        });
        const body = await response.json().catch(() => ({}));
        if (response.ok) return parseModelJson(body);
        lastError = body?.error?.message || `Gemini HTTP ${response.status}`;
        if (response.status === 429) {
          throw new Error("Limite gratuito do Gemini atingido. Aguarde cerca de 60 segundos antes de tentar novamente. Nenhum dado foi salvo.");
        }
        if (![500, 502, 503, 504].includes(response.status)) break;
      } catch (error) {
        lastError = error instanceof Error ? error.message : "Falha ao consultar a IA.";
      }
      if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 700));
    }
  }
  throw new Error(`Páginas ${firstPage + 1}-${lastPage + 1}: ${lastError}`);
}

function mergeChunks(chunks: Extracted[]): Extracted {
  const merged: Extracted = {
    school_name: null, school_year: null, class_name: null, grade_level: null, shift: null,
    periods: [], subjects: [], students: [], warnings: []
  };
  const periodKeys = new Set<string>();
  const subjectKeys = new Set<string>();
  const studentMap = new Map<string, Extracted["students"][number]>();
  const gradeKeys = new Set<string>();

  for (const part of chunks) {
    for (const field of ["school_name", "school_year", "class_name", "grade_level", "shift"] as const) {
      if (!merged[field] && part[field]) (merged as any)[field] = part[field];
    }
    for (const period of part.periods || []) {
      const key = normalize(period.label);
      if (key && !periodKeys.has(key)) { periodKeys.add(key); merged.periods.push(period); }
    }
    for (const subject of part.subjects || []) {
      const key = normalize(subject.name);
      if (!key) continue;
      if (!subjectKeys.has(key)) { subjectKeys.add(key); merged.subjects.push(subject); }
      else if (subject.teacher_name) {
        const existing = merged.subjects.find(item => normalize(item.name) === key);
        if (existing && !existing.teacher_name) existing.teacher_name = subject.teacher_name;
      }
    }
    for (const student of part.students || []) {
      if (!student?.full_name?.trim()) continue;
      const code = normalize(student.enrollment_code);
      const name = normalize(student.full_name);
      const key = code ? `matricula:${code}` : `nome:${name}`;
      let target = studentMap.get(key);
      if (!target) {
        target = { ...student, grades: [] };
        studentMap.set(key, target);
        merged.students.push(target);
      }
      for (const grade of student.grades || []) {
        const gradeKey = [key, normalize(grade.subject_name), normalize(grade.period_label), normalize(grade.assessment_label)].join("|");
        if (!gradeKeys.has(gradeKey)) {
          gradeKeys.add(gradeKey);
          target.grades.push(grade);
        } else {
          const previous = target.grades.find(item =>
            normalize(item.subject_name) === normalize(grade.subject_name) &&
            normalize(item.period_label) === normalize(grade.period_label) &&
            normalize(item.assessment_label) === normalize(grade.assessment_label)
          );
          if (previous) {
            if (previous.original_grade == null && grade.original_grade != null) previous.original_grade = grade.original_grade;
            if (previous.recovery_grade == null && grade.recovery_grade != null) previous.recovery_grade = grade.recovery_grade;
            if (previous.absences == null && grade.absences != null) previous.absences = grade.absences;
          }
        }
      }
    }
    merged.warnings.push(...(part.warnings || []));
  }
  merged.warnings = [...new Set(merged.warnings)];
  return merged;
}

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get("authorization");
    const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : "";
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!token || !supabaseUrl || !supabaseKey) {
      return NextResponse.json({ error: "Sessão inválida. Entre novamente no sistema." }, { status: 401 });
    }
    const supabase = createClient(supabaseUrl, supabaseKey);
    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    if (authError || !authData.user) {
      return NextResponse.json({ error: "Sessão expirada. Entre novamente." }, { status: 401 });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return NextResponse.json({ error: "A análise automática ainda não está configurada." }, { status: 503 });

    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.type !== "application/pdf" || file.size > 20 * 1024 * 1024) {
      return NextResponse.json({ error: "Envie um PDF válido de até 20 MB." }, { status: 400 });
    }

    const originalBytes = new Uint8Array(await file.arrayBuffer());
    const sourcePdf = await PDFDocument.load(originalBytes);
    const totalPages = sourcePdf.getPageCount();
    if (totalPages === 0) return NextResponse.json({ error: "O PDF não contém páginas." }, { status: 422 });

    // Blocos curtos evitam que a IA pare no meio da lista de alunos ou das tabelas de notas.
    const pagesPerChunk = 7;
    const ranges: Array<{ start: number; end: number }> = [];
    for (let start = 0; start < totalPages; start += pagesPerChunk) {
      ranges.push({ start, end: Math.min(start + pagesPerChunk - 1, totalPages - 1) });
    }

    // Processa sequencialmente: o plano gratuito do Gemini permite apenas 5 chamadas por minuto.
    const results: Extracted[] = new Array(ranges.length);
    let nextIndex = 0;
    const worker = async () => {
      while (true) {
        const index = nextIndex++;
        if (index >= ranges.length) return;
        const range = ranges[index];
        results[index] = await analyzeChunk(apiKey, originalBytes, range.start, range.end);
      }
    };
    await worker();

    const extracted = mergeChunks(results);
    if (!extracted.students.length || !extracted.subjects.length) {
      return NextResponse.json({ error: "Não foi possível identificar alunos e disciplinas suficientes no documento.", diagnostic: "EMPTY_EXTRACTION" }, { status: 422 });
    }

    const pageCoverage = ranges.map((range, index) => ({
      pages: `${range.start + 1}-${range.end + 1}`,
      students: results[index].students.length
    }));
    return NextResponse.json({
      extracted,
      fileName: file.name,
      extraction: {
        totalPages,
        processedChunks: ranges.length,
        studentsIdentified: extracted.students.length,
        pageCoverage,
        warnings: extracted.warnings
      }
    });
  } catch (error) {
    console.error("PDF analysis failed:", error);
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Erro inesperado ao analisar o PDF.",
      diagnostic: "PDF_CHUNK_ANALYSIS_FAILED"
    }, { status: 500 });
  }
}
