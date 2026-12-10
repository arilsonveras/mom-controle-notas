import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import DOMMatrix from "@thednp/dommatrix";
import * as XLSX from "xlsx";

export const runtime = "nodejs";
export const maxDuration = 60;

type Grade = {
  subject_name: string;
  period_label: string;
  assessment_label: string;
  original_grade: number | null;
  recovery_grade: number | null;
  absences: number | null;
};
type Student = {
  full_name: string;
  enrollment_code: string | null;
  grades: Grade[];
};
type Extracted = {
  school_name: string;
  school_year: number;
  class_name: string;
  grade_level: string | null;
  shift: string | null;
  periods: Array<{ label: string; order: number }>;
  subjects: Array<{ name: string; teacher_name: string | null }>;
  students: Student[];
  warnings: string[];
};

type PositionedText = { text: string; x: number; y: number; width: number };

const normalize = (value: unknown) => String(value ?? "")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, " ").trim();

function groupLines(items: PositionedText[]) {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: Array<{ y: number; items: PositionedText[] }> = [];
  for (const item of sorted) {
    let line = lines.find(candidate => Math.abs(candidate.y - item.y) <= 2.8);
    if (!line) {
      line = { y: item.y, items: [] };
      lines.push(line);
    }
    line.items.push(item);
    line.y = line.items.reduce((sum, part) => sum + part.y, 0) / line.items.length;
  }
  return lines.map(line => ({ ...line, items: line.items.sort((a, b) => a.x - b.x) }));
}

function lineText(line: { items: PositionedText[] } | undefined, minX = 0, maxX = 1000) {
  return (line?.items || [])
    .filter(item => item.x >= minX && item.x <= maxX)
    .map(item => item.text.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function numberFromCell(value: string): number | null {
  if (!/^\d{1,2}(?:[.,]\d{1,2})?$/.test(value.trim())) return null;
  const number = Number(value.replace(",", "."));
  return Number.isFinite(number) && number >= 0 && number <= 10 ? number : null;
}

function getColumnCenters(lines: ReturnType<typeof groupLines>) {
  const header = lines
    .filter(line => line.y >= 125 && line.y <= 140)
    .flatMap(line => line.items)
    .filter(item => /^(1ª|2ª|3ª|4ª|REC\.?)$/i.test(item.text.trim()))
    .sort((a, b) => a.x - b.x);
  if (header.length >= 8) return header.slice(0, 8).map(item => item.x);
  // Posição das oito colunas de avaliação no modelo de boletim adotado.
  return [278, 305, 324, 351, 370, 397, 416, 443];
}

function parsePage(items: PositionedText[], pageNumber: number) {
  const lines = groupLines(items);
  const metadataLine = lines
    .filter(line => line.y >= 108 && line.y <= 116)
    .sort((a, b) => Math.abs(a.y - 111.5) - Math.abs(b.y - 111.5))[0];
  const schoolLine = lines
    .filter(line => line.y >= 72 && line.y <= 84)
    .sort((a, b) => Math.abs(a.y - 77.6) - Math.abs(b.y - 77.6))[0];

  const classFull = lineText(metadataLine, 35, 330);
  const subjectName = lineText(metadataLine, 350, 535);
  const teacherName = lineText(metadataLine, 550, 790);
  const schoolName = lineText(schoolLine, 15, 520)
    .replace(/\s*\( INEP\s*:/i, " (INEP:")
    .replace(/\s+/g, " ")
    .trim();
  const allText = items.map(item => item.text).join(" ");
  const yearMatch = allText.match(/MAPA\s+DE\s+NOTAS\s*[-–]?\s*(20\d{2})/i);
  const classParts = classFull.split("/").map(part => part.trim()).filter(Boolean);
  const gradeLevel = classParts.length >= 3 ? classParts[2] : (classParts[0] || null);
  const shift = classParts.length >= 2 ? classParts[1] : null;
  const className = classParts[0] || classFull;

  const centers = getColumnCenters(lines);
  const rows: Array<{ ordinal: number; name: string; grades: Array<number | null> }> = [];
  for (const line of lines) {
    if (line.y < 140 || line.y > 590) continue;
    const orderItem = line.items.find(item => item.x >= 12 && item.x <= 38 && /^\d{1,2}$/.test(item.text.trim()));
    if (!orderItem) continue;
    const ordinal = Number(orderItem.text.trim());
    if (ordinal < 1 || ordinal > 100) continue;
    const name = line.items
      .filter(item => item.x > 35 && item.x < 268)
      .sort((a, b) => a.x - b.x)
      .map(item => item.text.trim())
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (name.length < 3) continue;

    const grades: Array<number | null> = Array(8).fill(null);
    for (const cell of line.items) {
      if (cell.x < 260 || cell.x > 460) continue;
      const value = numberFromCell(cell.text.trim());
      if (value == null) continue;
      let nearest = -1;
      let distance = Infinity;
      centers.forEach((center, index) => {
        const currentDistance = Math.abs(center - cell.x);
        if (currentDistance < distance) { distance = currentDistance; nearest = index; }
      });
      if (nearest >= 0 && distance <= 15) grades[nearest] = value;
    }
    rows.push({ ordinal, name, grades });
  }

  return {
    pageNumber,
    schoolName,
    schoolYear: yearMatch ? Number(yearMatch[1]) : null,
    classFull,
    className,
    gradeLevel,
    shift,
    subjectName,
    teacherName: teacherName || null,
    rows
  };
}

function buildWorkbook(extracted: Extracted) {
  const workbook = XLSX.utils.book_new();
  const studentsSheet = XLSX.utils.aoa_to_sheet([
    ["Nome do aluno", "Matrícula"],
    ...extracted.students.map(student => [student.full_name, student.enrollment_code || ""])
  ]);
  const subjectsSheet = XLSX.utils.aoa_to_sheet([
    ["Disciplina", "Professor"],
    ...extracted.subjects.map(subject => [subject.name, subject.teacher_name || ""])
  ]);
  const gradesSheet = XLSX.utils.aoa_to_sheet([
    ["Aluno", "Disciplina", "Período", "Nota original", "Recuperação", "Nota considerada"],
    ...extracted.students.flatMap(student => student.grades.map(grade => [
      student.full_name,
      grade.subject_name,
      grade.period_label,
      grade.original_grade,
      grade.recovery_grade,
      grade.recovery_grade ?? grade.original_grade
    ]))
  ]);
  const summarySheet = XLSX.utils.aoa_to_sheet([
    ["Escola", extracted.school_name],
    ["Ano letivo", extracted.school_year],
    ["Turma", extracted.class_name],
    ["Etapa", extracted.grade_level || ""],
    ["Turno", extracted.shift || ""],
    ["Quantidade de alunos", extracted.students.length],
    ["Quantidade de disciplinas", extracted.subjects.length],
    ["Registros de notas", extracted.students.reduce((sum, student) => sum + student.grades.length, 0)]
  ]);
  XLSX.utils.book_append_sheet(workbook, summarySheet, "Resumo");
  XLSX.utils.book_append_sheet(workbook, studentsSheet, "Alunos");
  XLSX.utils.book_append_sheet(workbook, subjectsSheet, "Disciplinas");
  XLSX.utils.book_append_sheet(workbook, gradesSheet, "Notas");
  const output = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
  return Buffer.from(output).toString("base64");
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

    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.type !== "application/pdf" || file.size > 20 * 1024 * 1024) {
      return NextResponse.json({ error: "Envie um PDF válido de até 20 MB." }, { status: 400 });
    }

    // pdfjs-dist expects the browser DOMMatrix global even when only extracting text.
    (globalThis as any).DOMMatrix = DOMMatrix;
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const loadingTask = getDocument({
      data: bytes,
      useSystemFonts: true,
      isEvalSupported: false,
      disableFontFace: true
    });
    const pdf = await loadingTask.promise;
    if (!pdf.numPages) return NextResponse.json({ error: "O PDF não contém páginas." }, { status: 422 });

    const pageResults = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const positioned: PositionedText[] = [];
      for (const rawItem of content.items as any[]) {
        if (typeof rawItem.str !== "string" || !rawItem.str.trim() || !Array.isArray(rawItem.transform)) continue;
        const transform = rawItem.transform as number[];
        const scale = Math.hypot(transform[0], transform[1]) || 1;
        const ux = transform[0] / scale;
        const uy = transform[1] / scale;
        const start = viewport.convertToViewportPoint(transform[4], transform[5]);
        const end = viewport.convertToViewportPoint(
          transform[4] + ux * (Number(rawItem.width) || 0),
          transform[5] + uy * (Number(rawItem.width) || 0)
        );
        positioned.push({
          text: rawItem.str,
          x: (start[0] + end[0]) / 2,
          y: (start[1] + end[1]) / 2,
          width: Math.abs(end[0] - start[0])
        });
      }
      pageResults.push(parsePage(positioned, pageNumber));
      page.cleanup();
    }
    await pdf.destroy();

    const first = pageResults.find(page => page.subjectName && page.rows.length);
    if (!first) {
      return NextResponse.json({
        error: "Não foi possível reconhecer a tabela do boletim. O arquivo precisa seguir o modelo digital utilizado pela escola.",
        diagnostic: "TABLE_LAYOUT_NOT_RECOGNIZED"
      }, { status: 422 });
    }

    const warnings: string[] = [];
    const schoolName = first.schoolName;
    const className = first.className;
    const schoolYear = first.schoolYear || new Date().getFullYear();
    const subjectMap = new Map<string, { name: string; teacher_name: string | null }>();
    const studentMap = new Map<string, Student>();
    const subjectRoster = new Map<string, Set<number>>();
    const pageCoverage: Array<{ page: number; subject: string; students: number; firstOrdinal: number | null; lastOrdinal: number | null }> = [];

    for (const page of pageResults) {
      if (!page.subjectName || !page.rows.length) {
        warnings.push("A página " + page.pageNumber + " não apresentou uma tabela de alunos reconhecível.");
        continue;
      }
      if (normalize(page.schoolName) !== normalize(schoolName) || normalize(page.className) !== normalize(className)) {
        warnings.push("Foram encontrados dados de outra escola ou turma na página " + page.pageNumber + ".");
        continue;
      }
      const subjectKey = normalize(page.subjectName);
      if (!subjectMap.has(subjectKey)) subjectMap.set(subjectKey, { name: page.subjectName, teacher_name: page.teacherName });
      else if (page.teacherName && !subjectMap.get(subjectKey)?.teacher_name) subjectMap.get(subjectKey)!.teacher_name = page.teacherName;
      if (!subjectRoster.has(subjectKey)) subjectRoster.set(subjectKey, new Set<number>());
      const roster = subjectRoster.get(subjectKey)!;
      const sortedOrdinals = page.rows.map(row => row.ordinal).sort((a, b) => a - b);
      pageCoverage.push({
        page: page.pageNumber,
        subject: page.subjectName,
        students: page.rows.length,
        firstOrdinal: sortedOrdinals[0] ?? null,
        lastOrdinal: sortedOrdinals[sortedOrdinals.length - 1] ?? null
      });

      for (const row of page.rows) {
        roster.add(row.ordinal);
        const studentKey = normalize(row.name);
        if (!studentMap.has(studentKey)) studentMap.set(studentKey, { full_name: row.name, enrollment_code: null, grades: [] });
        const student = studentMap.get(studentKey)!;
        for (let periodIndex = 0; periodIndex < 4; periodIndex++) {
          const original = row.grades[periodIndex * 2] ?? null;
          const recovery = row.grades[periodIndex * 2 + 1] ?? null;
          if (original == null && recovery == null) continue;
          const periodLabel = (periodIndex + 1) + "º Bimestre";
          const existing = student.grades.find(grade =>
            normalize(grade.subject_name) === subjectKey &&
            normalize(grade.period_label) === normalize(periodLabel)
          );
          if (!existing) {
            student.grades.push({
              subject_name: page.subjectName,
              period_label: periodLabel,
              assessment_label: "Nota do bimestre",
              original_grade: original,
              recovery_grade: recovery,
              absences: null
            });
          } else {
            if (existing.original_grade == null && original != null) existing.original_grade = original;
            if (existing.recovery_grade == null && recovery != null) existing.recovery_grade = recovery;
          }
        }
      }
    }

    const subjects = [...subjectMap.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    const students = [...studentMap.values()].sort((a, b) => a.full_name.localeCompare(b.full_name, "pt-BR"));
    const rosters = [...subjectRoster.values()];
    const referenceRoster = rosters[0] || new Set<number>();
    const referenceOrdinals = [...referenceRoster].sort((a, b) => a - b);
    for (const [index, roster] of [...subjectRoster.entries()]) {
      const ordinals = [...roster].sort((a, b) => a - b);
      if (ordinals.length !== referenceOrdinals.length || ordinals.some((value, i) => value !== referenceOrdinals[i])) {
        warnings.push("A lista de alunos da disciplina " + (subjects.find(subject => normalize(subject.name) === index)?.name || index) + " diverge das demais. Confira a planilha antes de importar.");
      }
    }

    if (!schoolName || !className || !subjects.length || !students.length) {
      return NextResponse.json({ error: "O PDF não contém escola, turma, disciplinas e alunos suficientes.", diagnostic: "INCOMPLETE_METADATA" }, { status: 422 });
    }
    if (warnings.some(warning => warning.includes("outra escola ou turma") || warning.includes("não apresentou uma tabela"))) {
      return NextResponse.json({
        error: "A conversão encontrou páginas sem correspondência com o padrão esperado. Nenhum dado foi salvo. Verifique o PDF.",
        warnings,
        diagnostic: "INCOMPLETE_PDF_CONVERSION"
      }, { status: 422 });
    }
    if (referenceOrdinals.length && referenceOrdinals.some((value, index) => value !== index + referenceOrdinals[0])) {
      warnings.push("A numeração dos alunos contém lacunas. Confira a lista completa na planilha.");
    }

    const extracted: Extracted = {
      school_name: schoolName,
      school_year: schoolYear,
      class_name: className,
      grade_level: first.gradeLevel,
      shift: first.shift,
      periods: [1, 2, 3, 4].map(order => ({ label: order + "º Bimestre", order })),
      subjects,
      students,
      warnings
    };
    const workbookBase64 = buildWorkbook(extracted);
    const gradesDetected = students.reduce((sum, student) => sum + student.grades.length, 0);
    return NextResponse.json({
      extracted,
      workbookBase64,
      fileName: file.name,
      extraction: {
        method: "native-pdf-table-extraction",
        totalPages: pdf.numPages,
        processedPages: pageResults.length,
        studentsIdentified: students.length,
        subjectsIdentified: subjects.length,
        gradesDetected,
        pageCoverage,
        warnings
      }
    });
  } catch (error) {
    console.error("Native PDF conversion failed:", error);
    return NextResponse.json({
      error: error instanceof Error ? error.message : "Erro inesperado ao converter o PDF.",
      diagnostic: "NATIVE_PDF_CONVERSION_FAILED"
    }, { status: 500 });
  }
}
