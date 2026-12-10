"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { BookOpen, GraduationCap, Upload, Users, LogOut, FileText, Search, Loader2, AlertCircle } from "lucide-react";

type ClassRow = { id: string; name: string; grade_level: string | null; shift: string | null };
type StudentRow = { id: string; full_name: string; class_id: string };
type ImportRow = { id: string; file_name: string; import_status: string; imported_at: string };
type TeacherRow = { id: string; full_name: string };
type SubjectRow = { id: string; name: string };
type AssignmentRow = { id: string; class_id: string; subject_id: string; teacher_id: string | null };
type PeriodRow = { id: string; label: string; period_order: number };
type SummaryRow = { student_id: string; full_name: string; class_name: string; subject_name: string; teacher_name: string | null; periods_with_grades: number; average_grade: number | null; academic_status: string };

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
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => listener.subscription.unsubscribe();
  }, []);

  async function loadData() {
    const [{ data: c }, { data: s }, { data: i }, { data: school }, { data: t }, { data: sub }, { data: a }, { data: p }, { data: sm }] = await Promise.all([
      supabase.from("classes").select("id,name,grade_level,shift").order("name"),
      supabase.from("students").select("id,full_name,class_id").order("full_name"),
      supabase.from("grade_imports").select("id,file_name,import_status,imported_at").order("imported_at", { ascending: false }).limit(8),
      supabase.from("schools").select("id,name").limit(1).maybeSingle(),
      supabase.from("teachers").select("id,full_name").order("full_name"),
      supabase.from("subjects").select("id,name").order("name"),
      supabase.from("class_subjects").select("id,class_id,subject_id,teacher_id").order("school_year"),
      supabase.from("assessment_periods").select("id,label,period_order").order("period_order"),
      supabase.from("student_subject_summary").select("student_id,full_name,class_name,subject_name,teacher_name,periods_with_grades,average_grade,academic_status").order("full_name")
    ]);
    setClasses(c || []); setStudents(s || []); setImports(i || []);
    setTeachers(t || []); setSubjects(sub || []); setAssignments(a || []); setPeriods(p || []); setSummaries(sm || []);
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
    setBusy(true); setMessage(""); setExtracted(null);
    try {
      const { data: auth } = await supabase.auth.getSession();
      if (!auth.session?.access_token) throw new Error("Sua sessão expirou. Entre novamente.");
      const body = new FormData(); body.append("file", file);
      const response = await fetch("/api/analyze-pdf", { method: "POST", headers: { Authorization: `Bearer ${auth.session.access_token}` }, body });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível analisar o PDF.");
      setExtracted(result.extracted);
      setMessage("Análise concluída. Confira os dados abaixo antes de confirmar a importação.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Falha na análise do PDF."); }
    setBusy(false);
  }

  async function confirmImport() {
    if (!extracted || !file) return;
    if (!extracted.school_name || !extracted.class_name || !extracted.students?.length || !extracted.subjects?.length) {
      return setMessage("A prévia não contém escola, turma, alunos e disciplinas suficientes. Revise o PDF ou envie outro arquivo.");
    }
    setBusy(true); setMessage("");
    const norm = (value: string) => value.trim().normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLowerCase().replace(/\\s+/g, " ");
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
      setFile(null); setExtracted(null); await loadData();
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

  const visibleStudents = useMemo(() => students.filter(s => s.full_name.toLowerCase().includes(search.toLowerCase())), [students, search]);

  if (!session) return <main className="login-shell"><section className="login-card">
    <div className="brand-mark"><GraduationCap size={28}/></div><p className="eyebrow">GESTÃO ESCOLAR</p>
    <h1>MOM <span>Controle de Notas</span></h1><p className="muted">Organize turmas, acompanhe resultados e mantenha o histórico de avaliações.</p>
    <form onSubmit={signIn} className="stack"><label>E-mail<input type="email" value={email} onChange={e=>setEmail(e.target.value)} required placeholder="seu@email.com"/></label><label>Senha<input type="password" value={password} onChange={e=>setPassword(e.target.value)} required placeholder="Sua senha"/></label><button disabled={busy}>{busy ? "Entrando..." : "Entrar no sistema"}</button></form>
    {message && <p className="notice">{message}</p>}<small>O acesso é restrito a usuários cadastrados no Supabase Auth.</small>
  </section></main>;

  return <main className="app-shell">
    <aside className="sidebar"><div className="side-brand"><div className="brand-mark"><GraduationCap/></div><div><b>MOM</b><small>Controle de Notas</small></div></div><div className="nav-active"><BookOpen size={18}/> Visão geral</div><div className="side-foot"><span className="online-dot"/> Sistema conectado</div></aside>
    <section className="main-area"><header className="topbar"><div><p className="eyebrow">PAINEL DE CONTROLE</p><h1>Visão geral</h1></div><button className="ghost" onClick={logout}><LogOut size={16}/> Sair</button></header>
      <div className="welcome"><div><p className="eyebrow">BEM-VINDO AO MOM</p><h2>Gestão de notas com organização e histórico.</h2><p>Cadastre sua escola, acompanhe turmas e receba boletins em PDF.</p></div><div className="welcome-icon"><GraduationCap size={48}/></div></div>
      <div className="stats"><article><span><Users/></span><small>Turmas cadastradas</small><strong>{classes.length}</strong></article><article><span><GraduationCap/></span><small>Alunos cadastrados</small><strong>{students.length}</strong></article><article><span><FileText/></span><small>Boletins recebidos</small><strong>{imports.length}</strong></article></div>
      <div className="columns">
      <section className="panel"><div className="panel-head"><div><h3>Cadastrar turma</h3><p>Organize as turmas do ano letivo de 2026.</p></div><BookOpen/></div>
        <form className="stack" onSubmit={createClass}><label>Nome da turma<input value={newClassName} onChange={e=>setNewClassName(e.target.value)} placeholder="Ex.: 6º Ano A" required/></label><label>Série / etapa<input value={newGradeLevel} onChange={e=>setNewGradeLevel(e.target.value)} placeholder="Ex.: 6º Ano"/></label><button disabled={busy || !schoolId}>Cadastrar turma</button></form>
        {!schoolId && <p className="hint">Cadastre primeiro a escola para liberar as turmas.</p>}
      </section>
      <section className="panel"><div className="panel-head"><div><h3>Cadastrar aluno</h3><p>O sistema verifica duplicidade dentro da turma.</p></div><Users/></div>
        {classes.length === 0 ? <p className="empty">Cadastre uma turma primeiro.</p> : <form className="stack" onSubmit={createStudent}><label>Turma<select value={studentClassId} onChange={e=>setStudentClassId(e.target.value)} required><option value="">Selecione a turma</option>{classes.map(cl=><option key={cl.id} value={cl.id}>{cl.name}</option>)}</select></label><label>Nome completo<input value={newStudentName} onChange={e=>setNewStudentName(e.target.value)} placeholder="Nome do aluno" required/></label><button disabled={busy}>Cadastrar aluno</button></form>}
      </section></div>
      <div className="columns">
      <section className="panel"><div className="panel-head"><div><h3>Professores</h3><p>Cadastre o corpo docente.</p></div><Users/></div><form className="stack" onSubmit={createTeacher}><label>Nome completo<input value={teacherName} onChange={e=>setTeacherName(e.target.value)} required/></label><button disabled={busy}>Cadastrar professor</button></form><small>{teachers.length} professor(es) cadastrado(s)</small></section>
      <section className="panel"><div className="panel-head"><div><h3>Disciplinas</h3><p>Cadastre as matérias da escola.</p></div><BookOpen/></div><form className="stack" onSubmit={createSubject}><label>Nome da disciplina<input value={subjectName} onChange={e=>setSubjectName(e.target.value)} placeholder="Ex.: Matemática" required/></label><button disabled={busy}>Cadastrar disciplina</button></form><small>{subjects.length} disciplina(s) cadastrada(s)</small></section></div>
      <section className="panel"><div className="panel-head"><div><h3>Vincular disciplina à turma</h3><p>Associe professor e disciplina para o ano letivo.</p></div><BookOpen/></div>
        <form className="stack" onSubmit={assignSubject}><label>Turma<select value={assignClassId} onChange={e=>setAssignClassId(e.target.value)} required><option value="">Selecione</option>{classes.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label><label>Disciplina<select value={assignSubjectId} onChange={e=>setAssignSubjectId(e.target.value)} required><option value="">Selecione</option>{subjects.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label><label>Professor (opcional)<select value={assignTeacherId} onChange={e=>setAssignTeacherId(e.target.value)}><option value="">Não definido</option>{teachers.map(x=><option key={x.id} value={x.id}>{x.full_name}</option>)}</select></label><button disabled={busy || !classes.length || !subjects.length}>Vincular</button></form>
        <div className="student-list">{assignments.map(a=><div key={a.id}><span>{classes.find(x=>x.id===a.class_id)?.name} · {subjects.find(x=>x.id===a.subject_id)?.name}</span><small>{teachers.find(x=>x.id===a.teacher_id)?.full_name || "Professor não definido"}</small></div>)}</div>
      </section>
      <section className="panel"><div className="panel-head"><div><h3>Lançar notas</h3><p>Notas de 0 a 10. A recuperação substitui a nota original da avaliação.</p></div><GraduationCap/></div>
        {!periods.length ? <p className="hint">Os períodos letivos ainda não foram configurados. Eles serão criados na próxima configuração do ano letivo.</p> : <form className="stack" onSubmit={saveGrade}>
        <label>Turma e disciplina<select value={gradeAssignmentId} onChange={e=>{setGradeAssignmentId(e.target.value);setGradeStudentId("");}} required><option value="">Selecione</option>{assignments.map(a=><option key={a.id} value={a.id}>{classes.find(x=>x.id===a.class_id)?.name} · {subjects.find(x=>x.id===a.subject_id)?.name}</option>)}</select></label>
        <label>Aluno<select value={gradeStudentId} onChange={e=>setGradeStudentId(e.target.value)} required><option value="">Selecione</option>{students.filter(s=>s.class_id===assignments.find(a=>a.id===gradeAssignmentId)?.class_id).map(s=><option key={s.id} value={s.id}>{s.full_name}</option>)}</select></label>
        <label>Período<select value={gradePeriodId} onChange={e=>setGradePeriodId(e.target.value)} required><option value="">Selecione</option>{periods.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
        <label>Identificação da avaliação<input value={gradeLabel} onChange={e=>setGradeLabel(e.target.value)} required placeholder="Ex.: Avaliação 1"/></label>
        <div className="columns"><label>Nota original<input type="number" min="0" max="10" step="0.1" value={originalGrade} onChange={e=>setOriginalGrade(e.target.value)}/></label><label>Nota de recuperação<input type="number" min="0" max="10" step="0.1" value={recoveryGrade} onChange={e=>setRecoveryGrade(e.target.value)}/></label></div>
        <button disabled={busy}>Salvar nota</button></form>}
      </section>
      <div className="columns"><section className="panel"><div className="panel-head"><div><h3>Enviar boletim</h3><p>PDF de até 20 MB. O arquivo fica em armazenamento privado.</p></div><Upload/></div>
        <form className="stack" onSubmit={uploadPdf}><label>Arquivo PDF<input type="file" accept="application/pdf,.pdf" onChange={e=>{setFile(e.target.files?.[0] || null);setExtracted(null);}} required/></label><button disabled={busy || !file}>{busy ? "Analisando PDF..." : "Analisar boletim com IA"}</button></form>{extracted && <div className="student-list"><div><b>Escola:</b> {extracted.school_name || "Não identificada"}</div><div><b>Turma:</b> {extracted.class_name || "Não identificada"} · {extracted.school_year || "Ano não identificado"}</div><div><b>Disciplinas:</b> {(extracted.subjects || []).map((x:any)=>x.name).join(", ") || "Nenhuma"}</div><div><b>Alunos identificados:</b> {(extracted.students || []).length}</div><div><b>Notas detectadas:</b> {(extracted.students || []).reduce((n:number,x:any)=>n+(x.grades?.length || 0),0)}</div>{(extracted.warnings || []).map((w:string,i:number)=><small key={i}>Atenção: {w}</small>)}<button type="button" disabled={busy} onClick={confirmImport}>Confirmar e importar dados</button></div>}
      </section>
      <section className="panel"><div className="panel-head"><div><h3>Configuração inicial</h3><p>Informe o nome da unidade escolar.</p></div><BookOpen/></div><form className="stack" onSubmit={createSchool}><label>Nome da escola<input value={schoolName} onChange={e=>setSchoolName(e.target.value)} placeholder="Ex.: Escola Municipal..." required/></label><button disabled={busy}>Salvar escola</button></form><p className="hint">Média para aprovação: <b>6,0</b>. A nota de recuperação substitui a nota original da avaliação.</p></section></div>
      <section className="panel list-panel"><div className="panel-head"><div><h3>Alunos</h3><p>Pesquisa rápida dos registros existentes.</p></div><div className="search"><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar aluno"/></div></div>
        {visibleStudents.length ? <div className="student-list">{visibleStudents.slice(0,30).map(s=><div key={s.id}><span>{s.full_name}</span><small>{classes.find(c=>c.id===s.class_id)?.name || "Turma"}</small></div>)}</div> : <p className="empty">Nenhum aluno cadastrado ainda.</p>}
      </section>
      <section className="panel list-panel"><div className="panel-head"><div><h3>Desempenho por disciplina</h3><p>Médias calculadas com as notas efetivas; recuperação substitui a nota original.</p></div><GraduationCap/></div>
        {summaries.length ? <div className="student-list">{summaries.map((x,i)=><div key={x.student_id+"-"+x.subject_name+"-"+i}><span>{x.full_name} · {x.subject_name}</span><small>{x.class_name} · {x.periods_with_grades} período(s) com notas · Média: {x.average_grade == null ? "Em apuração" : Number(x.average_grade).toFixed(1)} · {x.academic_status}</small></div>)}</div> : <p className="empty">As médias aparecerão após o lançamento das notas.</p>}
      </section>
      <section className="panel list-panel"><div className="panel-head"><div><h3>Histórico de importações</h3><p>Os arquivos recebidos permanecem registrados.</p></div><FileText/></div>
        {imports.length ? imports.map(i=><div className="import-row" key={i.id}><span>{i.file_name}</span><small className={"status "+i.import_status}>{i.import_status}</small></div>) : <p className="empty">Nenhum boletim enviado.</p>}
      </section>
      {message && <p className="notice"><AlertCircle size={16}/>{message}</p>}
      <footer>MOM · Controle de Notas · 2026</footer>
    </section>
  </main>;
}