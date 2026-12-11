"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { GraduationCap, Upload, Users, LogOut, FileText, Search, AlertCircle, ArrowLeft, Trash2, School, ExternalLink } from "lucide-react";

type ClassRow = { id: string; name: string; grade_level: string | null; shift: string | null };
type StudentRow = { id: string; full_name: string; class_id: string };
type ImportRow = { id: string; file_name: string; import_status: string; imported_at: string };
type TeacherRow = { id: string; full_name: string };
type SubjectRow = { id: string; name: string };
type AssignmentRow = { id: string; class_id: string; subject_id: string; teacher_id: string | null };
type PeriodRow = { id: string; label: string; period_order: number };
type SyncConnectionRow = { id: string; status: string; last_sync_at: string | null };
type SummaryRow = { student_id: string; full_name: string; class_id: string; class_subject_id: string; class_name: string; subject_name: string; teacher_name: string | null; periods_with_grades: number; average_grade: number | null; academic_status: string };

export default function Home() {
  const [session, setSession] = useState<any>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [imports, setImports] = useState<ImportRow[]>([]);
  const [schoolName, setSchoolName] = useState("");
  const [schoolId, setSchoolId] = useState("");
  const [newClassName, setNewClassName] = useState("");
  const [newGradeLevel, setNewGradeLevel] = useState("");
  const [newStudentName, setNewStudentName] = useState("");
  const [studentClassId, setStudentClassId] = useState("");
  const [teachers, setTeachers] = useState<TeacherRow[]>([]);
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [assignments, setAssignments] = useState<AssignmentRow[]>([]);
  const [periods, setPeriods] = useState<PeriodRow[]>([]);
  const [syncConnection, setSyncConnection] = useState<SyncConnectionRow | null>(null);
  const [summaries, setSummaries] = useState<SummaryRow[]>([]);
  const [teacherName, setTeacherName] = useState("");
  const [subjectName, setSubjectName] = useState("");
  const [assignClassId, setAssignClassId] = useState("");
  const [assignSubjectId, setAssignSubjectId] = useState("");
  const [assignTeacherId, setAssignTeacherId] = useState("");
  const [gradeAssignmentId, setGradeAssignmentId] = useState("");
  const [gradeStudentId, setGradeStudentId] = useState("");
  const [gradePeriodId, setGradePeriodId] = useState("");
  const [gradeLabel, setGradeLabel] = useState("Avaliação 1");
  const [originalGrade, setOriginalGrade] = useState("");
  const [recoveryGrade, setRecoveryGrade] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [extracted, setExtracted] = useState<any>(null);
  const [workbookBase64, setWorkbookBase64] = useState<string | null>(null);
  const [extractionInfo, setExtractionInfo] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [selectedClassId, setSelectedClassId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{type:"class"|"student";id:string;label:string}|null>(null);
  const [deletePassword, setDeletePassword] = useState("");

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => listener.subscription.unsubscribe();
  }, []);

  async function loadData() {
    const [{ data: c }, { data: s }, { data: i }, { data: school }, { data: t }, { data: sub }, { data: a }, { data: p }, { data: sm }, { data: sync }] = await Promise.all([
      supabase.from("classes").select("id,name,grade_level,shift").order("name"),
      supabase.from("students").select("id,full_name,class_id").order("full_name"),
      supabase.from("grade_imports").select("id,file_name,import_status,imported_at").order("imported_at", { ascending: false }).limit(8),
      supabase.from("schools").select("id,name").limit(1).maybeSingle(),
      supabase.from("teachers").select("id,full_name").order("full_name"),
      supabase.from("subjects").select("id,name").order("name"),
      supabase.from("class_subjects").select("id,class_id,subject_id,teacher_id").order("school_year"),
      supabase.from("assessment_periods").select("id,label,period_order").order("period_order"),
      supabase.from("student_subject_summary").select("student_id,full_name,class_id,class_subject_id,class_name,subject_name,teacher_name,periods_with_grades,average_grade,academic_status").order("full_name"),
      supabase.from("external_sync_connections").select("id,status,last_sync_at").eq("provider","gestor_escolar_web").maybeSingle()
    ]);
    setClasses(c || []); setStudents(s || []); setImports(i || []);
    setTeachers(t || []); setSubjects(sub || []); setAssignments(a || []); setPeriods(p || []); setSummaries(sm || []); setSyncConnection(sync || null);
    if (school?.name) setSchoolName(school.name);
    if (school?.id) {
      setSchoolId(school.id);
      if (!p?.length) {
        const defaults = ["1º Bimestre", "2º Bimestre", "3º Bimestre", "4º Bimestre"].map((label, index) => ({
          school_id: school.id, label, period_order: index + 1, weight: 1
        }));
        const { error: periodError } = await supabase.from("assessment_periods").insert(defaults);
        if (!periodError) {
          const { data: createdPeriods } = await supabase.from("assessment_periods").select("id,label,period_order").eq("school_id", school.id).order("period_order");
          setPeriods(createdPeriods || []);
        }
      }
    }
  }

  useEffect(() => { if (session) loadData(); }, [session]);

  async function signIn(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMessage("");
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setMessage(error.message);
    setBusy(false);
  }

  async function uploadPdf(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return setMessage("Selecione um arquivo PDF.");
    if (file.type !== "application/pdf" || file.size > 20 * 1024 * 1024) return setMessage("Envie um PDF de até 20 MB.");
    setBusy(true); setMessage(""); setExtracted(null); setWorkbookBase64(null); setExtractionInfo(null);
    try {
      const { data: auth } = await supabase.auth.getSession();
      if (!auth.session?.access_token) throw new Error("Sua sessão expirou. Entre novamente.");
      const body = new FormData(); body.append("file", file);
      const response = await fetch("/api/analyze-pdf", { method: "POST", headers: { Authorization: `Bearer ${auth.session.access_token}` }, body });
      const responseText = await response.text();
      let result: any = null;
      try { result = responseText ? JSON.parse(responseText) : null; } catch {
        const detail = responseText.replace(/<[^>]*>/g, " ").replace(/\\s+/g, " ").trim().slice(0, 220);
        if (response.status === 504 || response.status === 524 || /timeout|timed out/i.test(detail)) {
          throw new Error("A análise do PDF excedeu o tempo limite do servidor. Tente novamente; se o arquivo tiver muitas páginas, divida-o em partes menores.");
        }
        throw new Error(detail || `O servidor retornou uma resposta inválida (HTTP ${response.status}).`);
      }
      if (!response.ok) throw new Error(result?.error || `Falha na análise (HTTP ${response.status}).`);
      setExtracted(result.extracted);
      setWorkbookBase64(result.workbookBase64 || null);
      setExtractionInfo(result.extraction || null);
      setMessage("Conversão concluída. Confira a planilha e os dados abaixo antes de confirmar a importação.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Falha na análise do PDF."); }
    setBusy(false);
  }

  async function confirmImport() {
    if (!extracted || !file) return;
    if (!extracted.school_name || !extracted.class_name || !extracted.students?.length || !extracted.subjects?.length) {
      return setMessage("A prévia não contém escola, turma, alunos e disciplinas suficientes. Revise o PDF ou envie outro arquivo.");
    }
    setBusy(true); setMessage("");
    const norm = (value: string) => value.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ");
    let importId: string | null = null;
    try {
      const year = Number(extracted.school_year) || new Date().getFullYear();
      let school = (await supabase.from("schools").select("id").eq("name", extracted.school_name).eq("school_year", year).maybeSingle()).data;
      if (!school) {
        const created = await supabase.from("schools").insert({ name: extracted.school_name, school_year: year }).select("id").single();
        if (created.error) throw created.error; school = created.data;
      }
      const clsResult = await supabase.from("classes").select("id").eq("school_id", school.id).eq("name", extracted.class_name).eq("school_year", year).maybeSingle();
      let cls = clsResult.data;
      if (!cls) {
        const created = await supabase.from("classes").insert({ school_id: school.id, name: extracted.class_name, grade_level: extracted.grade_level || null, shift: extracted.shift || null, school_year: year }).select("id").single();
        if (created.error) throw created.error; cls = created.data;
      }
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const storagePath = `${cls.id}/${Date.now()}-${safeName}`;
      const stored = await supabase.storage.from("boletins-pdf").upload(storagePath, file, { contentType: "application/pdf", upsert: false });
      if (stored.error) throw stored.error;
      const imp = await supabase.from("grade_imports").insert({ school_id: school.id, class_id: cls.id, file_name: file.name, storage_path: storagePath, import_status: "processing", extracted_metadata: extracted, rows_detected: extracted.students.reduce((sum: number, st: any) => sum + (st.grades?.length || 0), 0), warnings: extracted.warnings || [] }).select("id").single();
      if (imp.error) throw imp.error; importId = imp.data.id;
      const periodIds = new Map<string, string>();
      for (const [index, period] of (extracted.periods || []).entries()) {
        const label = String(period.label || "").trim(); if (!label) continue;
        const existing = await supabase.from("assessment_periods").select("id").eq("school_id", school.id).eq("label", label).maybeSingle();
        let p = existing.data;
        if (!p) { const made = await supabase.from("assessment_periods").insert({ school_id: school.id, label, period_order: Number(period.order) || index + 1, weight: 1 }).select("id").single(); if (made.error) throw made.error; p = made.data; }
        periodIds.set(norm(label), p.id);
      }
      if (!periodIds.size) {
        const defaults = ["1º Bimestre", "2º Bimestre", "3º Bimestre", "4º Bimestre"];
        for (const [index, label] of defaults.entries()) {
          const existing = await supabase.from("assessment_periods").select("id").eq("school_id", school.id).eq("label", label).maybeSingle();
          let p = existing.data;
          if (!p) { const made = await supabase.from("assessment_periods").insert({ school_id: school.id, label, period_order: index + 1, weight: 1 }).select("id").single(); if (made.error) throw made.error; p = made.data; }
          periodIds.set(norm(label), p.id);
        }
      }
      const subjectIds = new Map<string, string>();
      for (const subject of extracted.subjects) {
        const name = String(subject.name || "").trim(); if (!name) continue;
        let record = (await supabase.from("subjects").select("id").eq("name", name).maybeSingle()).data;
        if (!record) { const made = await supabase.from("subjects").insert({ name }).select("id").single(); if (made.error) throw made.error; record = made.data; }
        subjectIds.set(norm(name), record.id);
      }
      const assignmentIds = new Map<string, string>();
      for (const subject of extracted.subjects) {
        const subjectName = String(subject.name || "").trim(); const subjectId = subjectIds.get(norm(subjectName)); if (!subjectId) continue;
        let teacherId: string | null = null;
        const teacherName = String(subject.teacher_name || "").trim();
        if (teacherName) {
          let teacher = (await supabase.from("teachers").select("id").eq("full_name", teacherName).maybeSingle()).data;
          if (!teacher) { const made = await supabase.from("teachers").insert({ full_name: teacherName }).select("id").single(); if (made.error) throw made.error; teacher = made.data; }
          teacherId = teacher.id;
        }
        let assignment = (await supabase.from("class_subjects").select("id").eq("class_id", cls.id).eq("subject_id", subjectId).eq("school_year", year).maybeSingle()).data;
        if (!assignment) { const made = await supabase.from("class_subjects").insert({ class_id: cls.id, subject_id: subjectId, teacher_id: teacherId, school_year: year }).select("id").single(); if (made.error) throw made.error; assignment = made.data; }
        else if (teacherId) await supabase.from("class_subjects").update({ teacher_id: teacherId }).eq("id", assignment.id);
        assignmentIds.set(norm(subjectName), assignment.id);
      }
      let rowsInserted = 0;
      for (const student of extracted.students) {
        const fullName = String(student.full_name || "").trim(); if (!fullName) continue;
        const normalized = norm(fullName);
        let studentRow = (await supabase.from("students").select("id").eq("class_id", cls.id).eq("normalized_name", normalized).maybeSingle()).data;
        if (!studentRow) {
          const made = await supabase.from("students").insert({ class_id: cls.id, full_name: fullName, normalized_name: normalized, enrollment_code: student.enrollment_code || null }).select("id").single();
          if (made.error) throw made.error; studentRow = made.data;
        }
        for (const grade of (student.grades || [])) {
          const subjectId = assignmentIds.get(norm(String(grade.subject_name || "")));
          const periodId = periodIds.get(norm(String(grade.period_label || "")));
          if (!subjectId || !periodId) continue;
          const original = grade.original_grade == null ? null : Number(grade.original_grade);
          const recovery = grade.recovery_grade == null ? null : Number(grade.recovery_grade);
          if ((original == null && recovery == null) || (original != null && (original < 0 || original > 10)) || (recovery != null && (recovery < 0 || recovery > 10))) continue;
          const saved = await supabase.from("student_grades").upsert({ student_id: studentRow.id, class_subject_id: subjectId, period_id: periodId, assessment_label: String(grade.assessment_label || "Nota"), original_grade: original, recovery_grade: recovery, absences: grade.absences == null ? null : Number(grade.absences), source_import_id: importId }, { onConflict: "student_id,class_subject_id,period_id,assessment_label" });
          if (saved.error) throw saved.error; rowsInserted++;
        }
      }
      const updated = await supabase.from("grade_imports").update({ import_status: "processed", rows_inserted: rowsInserted, rows_updated: 0 }).eq("id", importId);
      if (updated.error) throw updated.error;
      setMessage(`Importação concluída: ${extracted.students.length} alunos e ${rowsInserted} registros de notas processados.`);
      setFile(null); setExtracted(null); setWorkbookBase64(null); setExtractionInfo(null); await loadData();
    } catch (error) {
      if (importId) await supabase.from("grade_imports").update({ import_status: "error", warnings: [...(extracted.warnings || []), error instanceof Error ? error.message : "Falha na gravação"] }).eq("id", importId);
      setMessage("A importação não foi concluída integralmente: " + (error instanceof Error ? error.message : "erro inesperado") + ". Consulte o histórico antes de tentar novamente.");
      await loadData();
    }
    setBusy(false);
  }

  async function createSchool(e: React.FormEvent) {
    e.preventDefault(); if (!schoolName.trim()) return;
    setBusy(true);
    const { error } = await supabase.from("schools").insert({ name: schoolName.trim(), school_year: 2026 });
    setMessage(error ? error.message : "Escola cadastrada."); if (!error) await loadData();
    setBusy(false);
  }

  async function createClass(e: React.FormEvent) {
    e.preventDefault();
    if (!schoolId) return setMessage("Cadastre primeiro a escola.");
    if (!newClassName.trim()) return;
    setBusy(true); setMessage("");
    const { error } = await supabase.from("classes").insert({
      school_id: schoolId, name: newClassName.trim(),
      grade_level: newGradeLevel.trim() || null, school_year: 2026
    });
    setMessage(error ? error.message : "Turma cadastrada com sucesso.");
    if (!error) { setNewClassName(""); setNewGradeLevel(""); await loadData(); }
    setBusy(false);
  }

  async function createStudent(e: React.FormEvent) {
    e.preventDefault();
    if (!studentClassId) return setMessage("Selecione a turma do aluno.");
    if (!newStudentName.trim()) return;
    setBusy(true); setMessage("");
    const normalized = newStudentName.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ");
    const { data: existing } = await supabase.from("students").select("id").eq("class_id", studentClassId).eq("normalized_name", normalized).maybeSingle();
    if (existing) { setMessage("Este aluno já está cadastrado nesta turma."); setBusy(false); return; }
    const { error } = await supabase.from("students").insert({
      class_id: studentClassId, full_name: newStudentName.trim(), normalized_name: normalized
    });
    setMessage(error ? error.message : "Aluno cadastrado com sucesso.");
    if (!error) { setNewStudentName(""); await loadData(); }
    setBusy(false);
  }

  async function createTeacher(e: React.FormEvent) {
    e.preventDefault(); if (!teacherName.trim()) return;
    setBusy(true); const { error } = await supabase.from("teachers").insert({ full_name: teacherName.trim() });
    setMessage(error ? error.message : "Professor cadastrado."); if (!error) { setTeacherName(""); await loadData(); } setBusy(false);
  }
  async function createSubject(e: React.FormEvent) {
    e.preventDefault(); if (!subjectName.trim()) return;
    setBusy(true); const { error } = await supabase.from("subjects").insert({ name: subjectName.trim() });
    setMessage(error ? error.message : "Disciplina cadastrada."); if (!error) { setSubjectName(""); await loadData(); } setBusy(false);
  }
  async function assignSubject(e: React.FormEvent) {
    e.preventDefault(); if (!assignClassId || !assignSubjectId) return;
    setBusy(true);
    const { error } = await supabase.from("class_subjects").insert({ class_id: assignClassId, subject_id: assignSubjectId, teacher_id: assignTeacherId || null, school_year: 2026 });
    setMessage(error ? error.message : "Disciplina vinculada à turma."); if (!error) await loadData(); setBusy(false);
  }
  async function saveGrade(e: React.FormEvent) {
    e.preventDefault();
    if (!gradeAssignmentId || !gradeStudentId || !gradePeriodId || !gradeLabel.trim()) return setMessage("Preencha todos os campos da avaliação.");
    const n = originalGrade === "" ? null : Number(originalGrade);
    const rec = recoveryGrade === "" ? null : Number(recoveryGrade);
    if (n === null && rec === null) return setMessage("Informe a nota original ou a nota de recuperação.");
    if ((n !== null && (!Number.isFinite(n) || n < 0 || n > 10)) || (rec !== null && (!Number.isFinite(rec) || rec < 0 || rec > 10))) return setMessage("As notas devem estar entre 0 e 10.");
    setBusy(true);
    const { error } = await supabase.from("student_grades").upsert({
      student_id: gradeStudentId, class_subject_id: gradeAssignmentId, period_id: gradePeriodId,
      assessment_label: gradeLabel.trim(), original_grade: n, recovery_grade: rec
    }, { onConflict: "student_id,class_subject_id,period_id,assessment_label" });
    setMessage(error ? error.message : "Nota salva. A recuperação substitui a nota original no resultado efetivo.");
    if (!error) { setOriginalGrade(""); setRecoveryGrade(""); await loadData(); }
    setBusy(false);
  }
  async function logout() { await supabase.auth.signOut(); setClasses([]); setStudents([]); setImports([]); }

  async function confirmDelete() {
    if (!deleteTarget || !deletePassword) return setMessage("Digite sua senha para confirmar a exclusão.");
    setBusy(true); setMessage("");
    try {
      const currentEmail = session?.user?.email;
      if (!currentEmail) throw new Error("Não foi possível validar o usuário conectado.");
      const { error: authError } = await supabase.auth.signInWithPassword({ email: currentEmail, password: deletePassword });
      if (authError) throw new Error("Senha incorreta. A exclusão não foi realizada.");
      const result = deleteTarget.type === "class"
        ? await supabase.from("classes").delete().eq("id", deleteTarget.id)
        : await supabase.from("students").delete().eq("id", deleteTarget.id);
      if (result.error) throw result.error;
      setMessage(deleteTarget.type === "class" ? "Turma e seus alunos excluídos." : "Aluno excluído.");
      if (deleteTarget.type === "class") setSelectedClassId(null);
      setDeleteTarget(null); setDeletePassword("");
      await loadData();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível excluir o registro.");
    }
    setBusy(false);
  }

  const visibleStudents = useMemo(() => students.filter(s => s.full_name.toLowerCase().includes(search.toLowerCase())), [students, search]);

  if (!session) return <main className="login-shell"><section className="login-card">
    <div className="brand-mark"><GraduationCap size={28}/></div><p className="eyebrow">GESTÃO ESCOLAR</p>
    <h1>MOM <span>Controle de Notas</span></h1><p className="muted">Organize turmas, acompanhe resultados e mantenha o histórico de avaliações.</p>
    <form onSubmit={signIn} className="stack"><label>E-mail<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required placeholder="seu@email.com"/></label><label>Senha<input type="password" value={password} onChange={e=>setPassword(e.target.value)} required placeholder="Sua senha"/></label><button disabled={busy}>{busy ? "Entrando..." : "Entrar no sistema"}</button></form>
    {message && <p className="notice">{message}</p>}<small>O acesso é restrito a usuários cadastrados no Supabase Auth.</small>
  </section></main>;

  const selectedClass = classes.find(c => c.id === selectedClassId);
  const classStudents = students.filter(s => s.class_id === selectedClassId).filter(s => s.full_name.toLowerCase().includes(search.toLowerCase()));
  const classSummaries = summaries.filter(x => x.class_id === selectedClassId);
  const averageFor = (studentId: string) => {
    const rows = classSummaries.filter(x => x.student_id === studentId && x.average_grade != null);
    if (!rows.length) return null;
    return rows.reduce((sum, row) => sum + Number(row.average_grade), 0) / rows.length;
  };

  return <main className="app-shell">
    <aside className="sidebar">
      <div className="side-brand"><div className="brand-mark"><GraduationCap/></div><div><b>MOM</b><small>Controle de Notas</small></div></div>
      <div className="nav-active"><School size={18}/> Turmas</div>
      <div className="side-foot"><span className="online-dot"/> Sistema conectado</div>
    </aside>
    <section className="main-area">
      <header className="topbar"><div><p className="eyebrow">GESTÃO ESCOLAR</p><h1>{selectedClass ? selectedClass.name : "Painel de turmas"}</h1></div><button className="ghost" onClick={logout}><LogOut size={16}/> Sair</button></header>
      {selectedClass ? <>
        <button className="ghost back-button" onClick={()=>{setSelectedClassId(null);setSearch("");}}><ArrowLeft size={16}/> Voltar às turmas</button>
        <section className="welcome"><div><p className="eyebrow">RELATÓRIO DA TURMA</p><h2>{selectedClass.name}</h2><p>{selectedClass.grade_level || "Etapa não informada"} · {selectedClass.shift || "Turno não informado"} · {selectedClass.grade_level ? "Acompanhamento de desempenho" : "Acompanhamento escolar"}</p></div><div className="welcome-icon"><Users size={44}/></div></section>
        <div className="stats">
          <article><span><Users/></span><small>Alunos na turma</small><strong>{students.filter(s=>s.class_id===selectedClass.id).length}</strong></article>
          <article><span><GraduationCap/></span><small>Com média igual ou superior a 6</small><strong>{classStudents.filter(s=>(averageFor(s.id) ?? 0)>=6).length}</strong></article>
          <article><span><AlertCircle/></span><small>Precisam melhorar / sem notas</small><strong>{classStudents.filter(s=>(averageFor(s.id) ?? 0)<6).length}</strong></article>
        </div>
        <section className="panel list-panel">
          <div className="panel-head"><div><h3>Relatório individual</h3><p>Média atual por aluno e quanto falta para alcançar a média 6,0.</p></div><div className="search"><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar aluno"/></div></div>
          {classStudents.length ? <div className="report-list">{classStudents.map(student=>{
            const avg=averageFor(student.id);
            const subjectsForStudent=classSummaries.filter(x=>x.student_id===student.id);
            return <article className="report-student" key={student.id}>
              <div className="report-student-head"><div><b>{student.full_name}</b><small>{subjectsForStudent.length} disciplina(s) no relatório</small></div><button className="danger small-button" onClick={()=>setDeleteTarget({type:"student",id:student.id,label:student.full_name})}><Trash2 size={14}/> Excluir aluno</button></div>
              <div className="student-overview"><span>Média geral atual: <b>{avg==null?"Sem notas":avg.toFixed(2)}</b></span><span>{avg==null?"Aguardando lançamento/importação":avg>=6?"Atingiu a média 6,0":`Precisa de mais ${(6-avg).toFixed(2)} ponto(s) na média`}</span></div>
              {subjectsForStudent.length ? <div className="subject-report">{subjectsForStudent.map((row,i)=><div key={row.class_subject_id+"-"+i}><span>{row.subject_name}</span><b>{row.average_grade==null?"Sem notas":Number(row.average_grade).toFixed(2)}</b><small>{row.average_grade==null?"Sem registros":Number(row.average_grade)>=6?"Atingiu 6,0":`Faltam ${(6-Number(row.average_grade)).toFixed(2)} para 6,0`}</small></div>)}</div>:<p className="empty">Ainda não há disciplinas ou notas importadas para este aluno.</p>}
            </article>;
          })}</div> : <p className="empty">Nenhum aluno encontrado nesta turma.</p>}
        </section>
        <section className="panel danger-zone"><div><h3>Excluir turma</h3><p>A exclusão da turma também remove seus alunos, notas e vínculos associados. O sistema solicitará sua senha.</p></div><button className="danger" onClick={()=>setDeleteTarget({type:"class",id:selectedClass.id,label:selectedClass.name})}><Trash2 size={16}/> Excluir turma</button></section>
      </> : <>
        <section className="welcome"><div><p className="eyebrow">BEM-VINDO AO MOM</p><h2>Boletins organizados. Resultados acompanhados.</h2><p>Envie o PDF para importar automaticamente os dados ou selecione uma turma para consultar o relatório.</p></div><div className="welcome-icon"><GraduationCap size={48}/></div></section>
        <div className="stats">
          <article><span><School/></span><small>Turmas cadastradas</small><strong>{classes.length}</strong></article>
          <article><span><Users/></span><small>Alunos cadastrados</small><strong>{students.length}</strong></article>
          <article><span><FileText/></span><small>Boletins recebidos</small><strong>{imports.length}</strong></article>
        </div>
        <section className="panel list-panel"><div className="panel-head"><div><h3>Gestor Escolar Web</h3><p>Conector preparado para sincronização de notas em modo de leitura.</p></div><ExternalLink/></div><p className="empty">{syncConnection?.status === "connected" ? "Conta vinculada. A leitura automática ainda depende da validação técnica do acesso ao portal." : "Aguardando validação do método autorizado de acesso (API ou exportação). Nenhuma senha do portal é armazenada pelo MOM."}</p>{syncConnection?.last_sync_at && <small>Última sincronização: {new Date(syncConnection.last_sync_at).toLocaleString("pt-BR")}</small>}<a className="download-sheet" href="https://gestorescolarweb.com.br/" target="_blank" rel="noreferrer">Abrir Gestor Escolar Web <ExternalLink size={14}/></a></section>
        <section className="panel upload-panel"><div className="panel-head"><div><h3>Enviar boletim em PDF</h3><p>O sistema converte o PDF digital em planilha Excel, identificando escola, turma, disciplinas, alunos e notas sem uso de IA.</p></div><Upload/></div>
          <form className="stack" onSubmit={uploadPdf}><label>Arquivo PDF<input type="file" accept="application/pdf,.pdf" onChange={e=>{setFile(e.target.files?.[0] || null);setExtracted(null);setWorkbookBase64(null);setExtractionInfo(null);}} required/></label><button disabled={busy || !file}>{busy ? "Convertendo PDF..." : "Converter PDF em planilha"}</button></form>
          {extracted && <div className="student-list preview-list"><div><b>Escola:</b> {extracted.school_name || "Não identificada"}</div><div><b>Turma:</b> {extracted.class_name || "Não identificada"} · {extracted.school_year || "Ano não identificado"}</div><div><b>Disciplinas:</b> {(extracted.subjects || []).map((x:any)=>x.name).join(", ") || "Nenhuma"}</div><div><b>Alunos identificados:</b> {(extracted.students || []).length}</div><div><b>Notas detectadas:</b> {(extracted.students || []).reduce((n:number,x:any)=>n+(x.grades?.length || 0),0)}</div><div><b>Páginas processadas:</b> {extractionInfo?.processedPages ?? "—"} · <b>Disciplinas:</b> {extractionInfo?.subjectsIdentified ?? extracted.subjects?.length ?? 0}</div>{(extracted.warnings || []).map((w:string,i:number)=><small key={i}>Atenção: {w}</small>)}{workbookBase64 && <a className="download-sheet" href={`data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${workbookBase64}`} download={(file?.name || "boletim").replace(/\.pdf$/i,"") + "-convertido.xlsx"}>Baixar planilha Excel para conferência</a>}<button type="button" disabled={busy} onClick={confirmImport}>Confirmar e importar dados</button></div>}
        </section>
        <section className="panel list-panel"><div className="panel-head"><div><h3>Turmas</h3><p>Clique em uma turma para abrir o relatório de desempenho dos alunos.</p></div><School/></div>
          {classes.length ? <div className="class-grid">{classes.map(cls=><button className="class-card" key={cls.id} onClick={()=>{setSelectedClassId(cls.id);setSearch("");}}><span className="class-card-icon"><Users/></span><b>{cls.name}</b><small>{students.filter(s=>s.class_id===cls.id).length} aluno(s) · {cls.grade_level || "Etapa não informada"}</small><span className="class-open">Abrir relatório →</span></button>)}</div> : <p className="empty">Nenhuma turma cadastrada. Envie um boletim em PDF para começar.</p>}
        </section>
        {imports.length>0 && <section className="panel list-panel"><div className="panel-head"><div><h3>Histórico de importações</h3><p>Arquivos recebidos e processados.</p></div><FileText/></div>{imports.map(item=><div className="import-row" key={item.id}><span>{item.file_name}</span><small className={"status "+item.import_status}>{item.import_status}</small></div>)}</section>}
      </>}
      {deleteTarget && <div className="modal-backdrop"><section className="confirm-modal"><div className="brand-mark"><AlertCircle/></div><h3>Confirmar exclusão</h3><p>Você está prestes a excluir <b>{deleteTarget.label}</b>{deleteTarget.type==="class"?" e todos os alunos e notas vinculados a esta turma":""}. Esta ação não poderá ser desfeita.</p><label>Digite sua senha de acesso<input type="password" value={deletePassword} onChange={e=>setDeletePassword(e.target.value)} autoComplete="current-password" placeholder="Senha da conta" /></label><div className="modal-actions"><button className="ghost" onClick={()=>{setDeleteTarget(null);setDeletePassword("");}}>Cancelar</button><button className="danger" disabled={busy || !deletePassword} onClick={confirmDelete}>{busy?"Validando...":"Confirmar exclusão"}</button></div></section></div>}
      {message && <p className="notice"><AlertCircle size={16}/>{message}</p>}
      <footer>MOM · Controle de Notas · 2026</footer>
    </section>
  </main>;
}
