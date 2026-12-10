"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { BookOpen, GraduationCap, Upload, Users, LogOut, FileText, Search, Loader2, AlertCircle } from "lucide-react";

type ClassRow = { id: string; name: string; grade_level: string | null; shift: string | null };
type StudentRow = { id: string; full_name: string; class_id: string };
type ImportRow = { id: string; file_name: string; import_status: string; imported_at: string };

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
  const [selectedClass, setSelectedClass] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => listener.subscription.unsubscribe();
  }, []);

  async function loadData() {
    const [{ data: c }, { data: s }, { data: i }, { data: school }] = await Promise.all([
      supabase.from("classes").select("id,name,grade_level,shift").order("name"),
      supabase.from("students").select("id,full_name,class_id").order("full_name"),
      supabase.from("grade_imports").select("id,file_name,import_status,imported_at").order("imported_at", { ascending: false }).limit(8),
      supabase.from("schools").select("id,name").limit(1).maybeSingle()
    ]);
    setClasses(c || []); setStudents(s || []); setImports(i || []);
    if (school?.name) setSchoolName(school.name);
    if (school?.id) setSchoolId(school.id);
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
    if (!selectedClass) return setMessage("Selecione a turma para vincular o boletim.");
    if (file.type !== "application/pdf" || file.size > 20 * 1024 * 1024) return setMessage("Envie um PDF de até 20 MB.");
    setBusy(true); setMessage("");
    const cls = classes.find(x => x.id === selectedClass);
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `${selectedClass}/${Date.now()}-${safeName}`;
    const { error: storageError } = await supabase.storage.from("boletins-pdf").upload(path, file, { contentType: "application/pdf", upsert: false });
    if (storageError) { setMessage(storageError.message); setBusy(false); return; }
    const { error } = await supabase.from("grade_imports").insert({
      class_id: selectedClass, file_name: file.name, storage_path: path, import_status: "pending"
    });
    if (error) setMessage("PDF enviado, mas não foi possível registrar a importação: " + error.message);
    else { setMessage("Boletim recebido e registrado. A extração automática ainda será ativada; nenhuma nota foi alterada."); setFile(null); await loadData(); }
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
    const normalized = newStudentName.trim().normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLowerCase().replace(/\\s+/g, " ");
    const { data: existing } = await supabase.from("students").select("id").eq("class_id", studentClassId).eq("normalized_name", normalized).maybeSingle();
    if (existing) { setMessage("Este aluno já está cadastrado nesta turma."); setBusy(false); return; }
    const { error } = await supabase.from("students").insert({
      class_id: studentClassId, full_name: newStudentName.trim(), normalized_name: normalized
    });
    setMessage(error ? error.message : "Aluno cadastrado com sucesso.");
    if (!error) { setNewStudentName(""); await loadData(); }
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
      <div className="columns"><section className="panel"><div className="panel-head"><div><h3>Enviar boletim</h3><p>PDF de até 20 MB. O arquivo fica em armazenamento privado.</p></div><Upload/></div>
        {classes.length === 0 ? <p className="empty">Cadastre uma turma antes de enviar boletins.</p> : <form className="stack" onSubmit={uploadPdf}><label>Turma<select value={selectedClass} onChange={e=>setSelectedClass(e.target.value)} required><option value="">Selecione a turma</option>{classes.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Arquivo PDF<input type="file" accept="application/pdf,.pdf" onChange={e=>setFile(e.target.files?.[0] || null)} required/></label><button disabled={busy || !file}>{busy ? "Enviando..." : "Enviar boletim"}</button></form>}
      </section>
      <section className="panel"><div className="panel-head"><div><h3>Configuração inicial</h3><p>Informe o nome da unidade escolar.</p></div><BookOpen/></div><form className="stack" onSubmit={createSchool}><label>Nome da escola<input value={schoolName} onChange={e=>setSchoolName(e.target.value)} placeholder="Ex.: Escola Municipal..." required/></label><button disabled={busy}>Salvar escola</button></form><p className="hint">Média para aprovação: <b>6,0</b>. A nota de recuperação substitui a nota original da avaliação.</p></section></div>
      <section className="panel list-panel"><div className="panel-head"><div><h3>Alunos</h3><p>Pesquisa rápida dos registros existentes.</p></div><div className="search"><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar aluno"/></div></div>
        {visibleStudents.length ? <div className="student-list">{visibleStudents.slice(0,30).map(s=><div key={s.id}><span>{s.full_name}</span><small>{classes.find(c=>c.id===s.class_id)?.name || "Turma"}</small></div>)}</div> : <p className="empty">Nenhum aluno cadastrado ainda.</p>}
      </section>
      <section className="panel list-panel"><div className="panel-head"><div><h3>Histórico de importações</h3><p>Os arquivos recebidos permanecem registrados.</p></div><FileText/></div>
        {imports.length ? imports.map(i=><div className="import-row" key={i.id}><span>{i.file_name}</span><small className={"status "+i.import_status}>{i.import_status}</small></div>) : <p className="empty">Nenhum boletim enviado.</p>}
      </section>
      {message && <p className="notice"><AlertCircle size={16}/>{message}</p>}
      <footer>MOM · Controle de Notas · 2026</footer>
    </section>
  </main>;
}