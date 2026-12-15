const json = (data, status=200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store",
    "access-control-allow-origin": "*", "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "content-type,authorization" }
});
const clean = v => String(v ?? "").trim().replace(/\s+/g, " ");
const norm = v => clean(v).toLocaleLowerCase("en").normalize("NFKC");
const escapeCsv = v => `"${String(v ?? "").replace(/"/g, '""')}"`;

export default {
 async fetch(request, env) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null,{status:204,headers:{
   "access-control-allow-origin":"*", "access-control-allow-methods":"GET,POST,OPTIONS",
   "access-control-allow-headers":"content-type,authorization"}});
  if (url.pathname === "/api/projects" && request.method === "GET") {
   const row = await env.DB.prepare("SELECT COUNT(*) AS total, SUM(assigned) AS used, SUM(CASE WHEN assigned=0 AND available=1 THEN 1 ELSE 0 END) AS remaining, SUM(CASE WHEN available=0 AND assigned=0 THEN 1 ELSE 0 END) AS unavailable FROM projects").first();
   return json({total: row.total, assigned: row.used || 0, remaining: row.remaining || 0, unavailable: row.unavailable || 0});
  }
  if (url.pathname === "/api/assign" && request.method === "POST") {
   let body; try { body = await request.json(); } catch { return json({error:"Please submit valid form data."},400); }
   const className=clean(body.className), section=clean(body.section);
   const n1=clean(body.student1Name), e1=clean(body.student1Enrollment);
   const n2=clean(body.student2Name), e2=clean(body.student2Enrollment);
   if (![className,section,n1,e1,n2,e2].every(Boolean)) return json({error:"Complete every field before assigning a project."},400);
   if (norm(e1)===norm(e2)) return json({error:"The two enrollment numbers must belong to different students."},400);
   const enrollments=[norm(e1),norm(e2)].sort();
   const pairKey=[norm(className),norm(section),...enrollments].join("|");
   try {
    const existing = await env.DB.prepare("SELECT a.*, p.title, p.category, p.brief FROM assignments a JOIN projects p ON p.id=a.project_id WHERE pair_key=?").bind(pairKey).first();
    if (existing) return json({assignment: existing, alreadyAssigned:true});
    // INSERT ... SELECT reserves an unassigned project under the UNIQUE(project_id)
    // constraint. The following D1 batch commits the assignment and marks it used atomically.
    let inserted = false;
    for (let attempt=0; attempt<8 && !inserted; attempt++) {
      try {
        const insert = env.DB.prepare(`INSERT INTO assignments
          (class_name,section,student1_name,student1_enrollment,student2_name,student2_enrollment,pair_key,project_id)
          SELECT ?,?,?,?,?,?,?,id FROM projects WHERE assigned=0 AND available=1 ORDER BY random() LIMIT 1`)
          .bind(className,section,n1,e1,n2,e2,pairKey);
        const markUsed = env.DB.prepare(`UPDATE projects SET assigned=1
          WHERE id=(SELECT project_id FROM assignments WHERE pair_key=?)`).bind(pairKey);
        const results = await env.DB.batch([insert, markUsed]);
        if (results[0].meta?.changes) inserted = true;
        else return json({error:"No projects are currently available to draw. Please contact your instructor."},409);
      } catch (allocationError) {
        const samePair = await env.DB.prepare("SELECT id FROM assignments WHERE pair_key=?").bind(pairKey).first();
        if (samePair) break; // Another simultaneous request for this pair won.
        // Another group may have claimed the randomly selected project; try another.
      }
    }
    const assignment = await env.DB.prepare("SELECT a.*, p.title, p.category, p.brief FROM assignments a JOIN projects p ON p.id=a.project_id WHERE a.pair_key=?").bind(pairKey).first();
    if (!assignment) return json({error:"Assignment could not be completed. Please retry once."},409);
    return json({assignment,alreadyAssigned:!inserted}, inserted?201:200);
   } catch (e) {
    // If concurrent requests race for the same pair, the unique pair key prevents a second assignment.
    const existing = await env.DB.prepare("SELECT a.*, p.title, p.category, p.brief FROM assignments a JOIN projects p ON p.id=a.project_id WHERE pair_key=?").bind(pairKey).first();
    if (existing) return json({assignment:existing,alreadyAssigned:true});
    return json({error:"Assignment could not be completed. Please retry once."},409);
   }
  }
  if (url.pathname === "/api/admin/assignments/delete" && request.method === "POST") {
   if (!env.ADMIN_TOKEN || request.headers.get("authorization") !== `Bearer ${env.ADMIN_TOKEN}`) return json({error:"Unauthorized"},401);
   let body; try { body=await request.json(); } catch { return json({error:"Invalid request."},400); }
   const id=Number(body.id);
   if (!Number.isInteger(id) || id<1) return json({error:"A valid group allocation is required."},400);
   const assignment=await env.DB.prepare("SELECT id,project_id FROM assignments WHERE id=?").bind(id).first();
   if (!assignment) return json({error:"This group allocation no longer exists. Refresh the page."},404);
   // D1 batch is transactional: release the project and remove its group allocation together.
   await env.DB.batch([
    env.DB.prepare("UPDATE projects SET assigned=0 WHERE id=?").bind(assignment.project_id),
    env.DB.prepare("DELETE FROM assignments WHERE id=?").bind(id)
   ]);
   return json({success:true,deletedAssignmentId:id,releasedProjectId:assignment.project_id});
  }
  if (url.pathname === "/api/admin/reset" && request.method === "POST") {
   if (!env.ADMIN_TOKEN || request.headers.get("authorization") !== `Bearer ${env.ADMIN_TOKEN}`) return json({error:"Unauthorized"},401);
   const count=await env.DB.prepare("SELECT COUNT(*) AS total FROM assignments").first();
   // Preserve each project's available flag; only clear assignment state and registrations.
   await env.DB.batch([
    env.DB.prepare("UPDATE projects SET assigned=0 WHERE id IN (SELECT project_id FROM assignments)"),
    env.DB.prepare("DELETE FROM assignments")
   ]);
   return json({success:true,deletedGroups:count.total||0});
  }
  if (url.pathname === "/api/admin/assignments" && request.method === "GET") {
   if (!env.ADMIN_TOKEN || request.headers.get("authorization") !== `Bearer ${env.ADMIN_TOKEN}`) return json({error:"Unauthorized"},401);
   const {results}=await env.DB.prepare(`SELECT a.id,a.class_name,a.section,a.student1_name,a.student1_enrollment,
    a.student2_name,a.student2_enrollment,p.title AS project_title,p.category,a.created_at
    FROM assignments a JOIN projects p ON p.id=a.project_id ORDER BY a.class_name,a.section,a.created_at`).all();
   if (url.searchParams.get("format")==="csv") {
    const cols=["id","class_name","section","student1_name","student1_enrollment","student2_name","student2_enrollment","project_title","category","created_at"];
    const csv=[cols.join(","),...results.map(r=>cols.map(c=>escapeCsv(r[c])).join(","))].join("\r\n");
    return new Response("\uFEFF"+csv,{headers:{"content-type":"text/csv; charset=utf-8","content-disposition":"attachment; filename=student-project-assignments.csv","cache-control":"no-store"}});
   }
   return json({assignments:results});
  }
  if (url.pathname === "/api/admin/projects" && request.method === "GET") {
   if (!env.ADMIN_TOKEN || request.headers.get("authorization") !== `Bearer ${env.ADMIN_TOKEN}`) return json({error:"Unauthorized"},401);
   const {results}=await env.DB.prepare(`SELECT p.id,p.title,p.category,p.brief,p.assigned,p.available,
    a.student1_name,a.student1_enrollment,a.student2_name,a.student2_enrollment,a.class_name,a.section
    FROM projects p LEFT JOIN assignments a ON a.project_id=p.id ORDER BY p.id`).all();
   const stats=await env.DB.prepare(`SELECT COUNT(*) AS total, SUM(assigned) AS assigned,
    SUM(CASE WHEN assigned=0 AND available=1 THEN 1 ELSE 0 END) AS available,
    SUM(CASE WHEN assigned=0 AND available=0 THEN 1 ELSE 0 END) AS unavailable
    FROM projects`).first();
   const groups=await env.DB.prepare("SELECT COUNT(*) AS total FROM assignments").first();
   return json({projects:results,stats:{...stats,groups:groups.total}});
  }
  if (url.pathname === "/api/admin/projects/availability" && request.method === "POST") {
   if (!env.ADMIN_TOKEN || request.headers.get("authorization") !== `Bearer ${env.ADMIN_TOKEN}`) return json({error:"Unauthorized"},401);
   let body; try { body=await request.json(); } catch { return json({error:"Invalid request."},400); }
   const id=Number(body.id), available=body.available===true ? 1 : body.available===false ? 0 : null;
   if (!Number.isInteger(id) || id<1 || available===null) return json({error:"A valid project and availability value are required."},400);
   const result=await env.DB.prepare("UPDATE projects SET available=? WHERE id=? AND assigned=0").bind(available,id).run();
   if (!result.meta?.changes) return json({error:"This project is already assigned or does not exist. Assigned projects cannot be changed."},409);
   return json({success:true});
  }
  if (url.pathname === "/admin") return env.ASSETS.fetch(new Request(new URL("/admin.html",request.url)));
  return env.ASSETS.fetch(request);
 }
};
