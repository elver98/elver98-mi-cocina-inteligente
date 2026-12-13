// Carga masiva de platos desde Excel. Usa data, save, id, etc. de app.js
const CATS=["Desayuno","Almuerzo","Cena","Postre","Otro"];
const COLS=[["ID",12],["Nombre",30],["Tipo de comida",17],["Porciones",11],["Tiempo (min)",13],["Imagen (URL)",30],["Video (URL)",30],["Ingredientes",48],["Preparación",60]];
const norm=s=>String(s??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim().replace(/\s+/g," ");
let pending=null;

async function downloadExcel(withData){
  const wb=new ExcelJS.Workbook();
  const ws=wb.addWorksheet("Platos",{views:[{state:"frozen",xSplit:2,ySplit:1}]});
  ws.columns=COLS.map(([header,width])=>({header,width,style:{alignment:{vertical:"top",wrapText:true}}}));
  ws.getRow(1).eachCell(c=>{c.font={bold:true,color:{argb:"FFFFFFFF"}};c.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF087C50"}}});
  if(withData)[...data.recipes].sort((a,b)=>String(a.code).localeCompare(String(b.code),"es",{numeric:true})).forEach(r=>ws.addRow([
    r.code,r.name,r.category,r.servings,r.time,(r.image||"").startsWith("data:")?"":r.image,r.url,
    (r.ingredients||[]).map(x=>`${x.name} - ${x.qty||0} - ${x.unit||""}`).join("\n"),r.steps]));
  const last=Math.max(500,ws.rowCount+200);
  for(let n=2;n<=last;n++)
    ws.getCell(`C${n}`).dataValidation={type:"list",allowBlank:true,formulae:[`"${CATS.join(",")}"`],showErrorMessage:true,error:"Elige un tipo de comida de la lista"};
  const help=wb.addWorksheet("Instrucciones");
  help.columns=[{width:18},{width:95}];
  [["Columna","Cómo llenarla"],
   ["ID","Déjalo vacío en platos nuevos. No lo cambies en platos existentes: con él se actualizan."],
   ["Nombre","Obligatorio en platos nuevos. Ejemplo: Pollo en salsa"],
   ["Tipo de comida","Obligatorio en platos nuevos: Desayuno, Almuerzo, Cena, Postre u Otro"],
   ["Porciones","Número entero. Si queda vacío en un plato nuevo: 2"],
   ["Tiempo (min)","Número de minutos. Ejemplo: 30"],
   ["Imagen (URL)","Opcional. Enlace de una foto"],
   ["Video (URL)","Opcional. Enlace de TikTok, YouTube, etc."],
   ["Ingredientes","ingrediente - cantidad - unidad, separados por punto y coma. Ejemplo: Arroz - 1 - taza; Pollo - 500 - gramos"],
   ["Preparación","Pasos separados por |  Ejemplo: Lava el arroz | Sofríe el pollo | Sirve"],
   ["Importante","Al actualizar, una celda vacía conserva lo que ya estaba guardado."]
  ].forEach(r=>help.addRow(r).alignment={wrapText:true,vertical:"top"});
  help.getRow(1).font={bold:true};
  const blob=new Blob([await wb.xlsx.writeBuffer()],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
  const a=document.createElement("a");a.href=URL.createObjectURL(blob);
  a.download=withData?"mis_platos.xlsx":"plantilla_platos.xlsx";a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

function cellText(cell){
  let v=cell.value;
  if(v&&typeof v==="object"){
    if(v.richText)v=v.richText.map(t=>t.text).join("");
    else if(v.hyperlink)v=v.hyperlink;
    else if("result" in v)v=v.result;
  }
  return String(v??"").trim();
}

function analyze(ws){
  const col={};ws.getRow(1).eachCell((c,i)=>col[norm(cellText(c))]=i);
  if(!col[norm("Nombre")]||!col[norm("Tipo de comida")])throw Error("El archivo no es la plantilla: faltan las columnas Nombre y Tipo de comida.");
  const result={create:[],update:[],same:0,errors:[]};
  const seen=new Set();let next=lastCode();
  ws.eachRow((row,n)=>{
    if(n===1)return;
    const get=h=>col[norm(h)]?cellText(row.getCell(col[norm(h)])):"";
    if(!COLS.some(([h])=>get(h)))return;
    const fail=m=>result.errors.push(`Fila ${n}: ${m}`);
    const code=get("ID").toUpperCase(), name=get("Nombre"), rawCat=get("Tipo de comida");
    const category=CATS.find(c=>norm(c)===norm(rawCat));
    if(rawCat&&!category)return fail(`"${rawCat}" no es un tipo de comida válido`);
    if(code&&!/^PL-\d+$/.test(code))return fail(`el ID "${code}" no es válido; déjalo vacío si el plato es nuevo`);
    // Primero por ID; si no, por nombre + tipo de comida
    let old=code&&data.recipes.find(r=>r.code===code);
    if(!old){
      const matches=data.recipes.filter(r=>norm(r.name)===norm(name)&&(!category||r.category===category));
      if(matches.length>1)return fail(`hay varios platos llamados "${name}"; indica el ID`);
      old=matches[0];
    }
    const key=old?old.id:`${norm(name)}|${category}`;
    if(seen.has(key)||(code&&seen.has(code)))return fail("plato repetido dentro del archivo");
    if(!old&&(!name||!category))return fail("un plato nuevo necesita Nombre y Tipo de comida");
    const changes={};
    if(name)changes.name=name;
    if(category)changes.category=category;
    for(const [h,prop,min] of [["Porciones","servings",1],["Tiempo (min)","time",0]]){
      if(!get(h))continue;
      const num=Number(get(h));
      if(!Number.isInteger(num)||num<min)return fail(`${h} debe ser un número entero desde ${min}`);
      changes[prop]=num;
    }
    if(get("Imagen (URL)"))changes.image=get("Imagen (URL)");
    if(get("Video (URL)"))changes.url=get("Video (URL)");
    if(get("Ingredientes")){
      const lines=get("Ingredientes").split(/[;\n]+/).map(x=>x.trim()).filter(Boolean);
      const bad=lines.find(l=>{const q=l.split(/\s+-\s+/)[1];return q&&parseQty(q)===null});
      if(bad)return fail(`cantidad no válida en "${bad}"`);
      changes.ingredients=parseIngredients(lines.join("\n"));
    }
    if(get("Preparación"))changes.steps=get("Preparación").split(/[|\n]+/).map(x=>x.trim()).filter(Boolean).join("\n");
    seen.add(key);if(code)seen.add(code);
    if(old){
      const differs=Object.keys(changes).some(k=>JSON.stringify(changes[k])!==JSON.stringify(old[k]));
      if(differs)result.update.push({old,recipe:{...old,...changes,updatedAt:new Date().toISOString()}});
      else result.same++;
    }else{
      const free=code&&!data.recipes.some(r=>r.code===code)&&!result.create.some(r=>r.code===code);
      const newCode=free?code:formatCode(++next);
      next=Math.max(next,Number(newCode.slice(3)));
      result.create.push({id:id(),code:newCode,servings:2,time:0,image:"",url:"",ingredients:[],steps:"",...changes,updatedAt:new Date().toISOString()});
    }
  });
  return result;
}

function showPreview(r){
  const items=[
    ...r.create.map(x=>`<li><b>Nuevo</b> ${esc(x.code)} · ${esc(x.name)} (${x.category})</li>`),
    ...r.update.map(({old,recipe})=>`<li><b>Actualiza</b> ${esc(old.code)} · ${esc(old.name)}${old.name!==recipe.name?` → ${esc(recipe.name)}`:""} (${recipe.category})</li>`),
    ...r.errors.map(e=>`<li class="import-error"><b>No se cargará</b> ${esc(e)}</li>`)];
  const total=r.create.length+r.update.length;
  $("importPreview").innerHTML=`<p><b>${r.create.length}</b> nuevos, <b>${r.update.length}</b> por actualizar, <b>${r.same}</b> sin cambios, <b>${r.errors.length}</b> con error</p><ul>${items.join("")}</ul>${total?`<button class="primary" id="confirmImport">Guardar ${total} ${total===1?"plato":"platos"}</button>`:""} <button class="secondary" id="cancelImport">Cerrar</button>`;
  $("importPreview").classList.remove("hidden");
  $("cancelImport").onclick=()=>$("importPreview").classList.add("hidden");
  if(total)$("confirmImport").onclick=()=>{
    pending.update.forEach(({recipe})=>{const i=data.recipes.findIndex(x=>x.id===recipe.id);if(i>=0)data.recipes[i]=recipe});
    data.recipes.unshift(...pending.create);
    try{save()}catch{toast("No hay espacio en el navegador para guardar");return}
    ensureWeek();renderRecipes();renderMenu();renderShopping();
    $("importPreview").classList.add("hidden");pending=null;toast(`${total} platos guardados`);
  };
}

$("templateBtn").onclick=()=>downloadExcel(false);
$("exportBtn").onclick=()=>downloadExcel(true);
$("importBtn").onclick=()=>$("importFile").click();
$("importFile").onchange=async e=>{
  const file=e.target.files[0];e.target.value="";if(!file)return;
  try{
    const wb=new ExcelJS.Workbook();await wb.xlsx.load(await file.arrayBuffer());
    pending=analyze(wb.getWorksheet("Platos")||wb.worksheets[0]);showPreview(pending);
  }catch(err){toast(err.message.startsWith("El archivo")?err.message:"No se pudo leer el archivo. Usa un .xlsx")}
};
save();renderRecipes();
