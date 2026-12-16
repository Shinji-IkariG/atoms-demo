// Synthetic examples generated in this workspace. Check core saving, not the optional filter.
export const otherExamples = {
  "cups": {
    "prompt": "陶艺班验收杯子，贴入随手记的记录，让 AI 提取杯号和容量。我核对后按 300±5 毫升判合格，缺测不猜，只存确认结果。",
    "result": {
      "title": "陶杯验收簿",
      "notes": "粘贴记录后可用 AI 提取，也可直接手工录入。试着填写 295、306 和空容量，核对三种判定后再保存。AI 请求需逐次确认。",
      "blueprint": {
        "goal": "将陶艺班的随手记录整理成杯子验收单，人工核对后按 300±5 毫升判定，仅保存确认过的结果。",
        "steps": [
          "粘贴随手记录，查看发送内容并点击 AI 提取，或直接手写草稿。",
          "核对每行杯号和容量，可修改、删除或增加行。缺测容量留空。",
          "实时查看合格、不合格和缺测数量，勾选已核对后确认保存。",
          "在已确认清单中查看记录，按杯号搜索或按判定筛选。"
        ],
        "checks": [
          "295 和 305 毫升均显示合格，294.9 和 305.1 毫升显示不合格。",
          "空容量显示缺测，0 毫升显示不合格。",
          "修改草稿后取消核对勾选，未核对时不能保存。成批保存后重新打开仍可看到确认记录。"
        ],
        "limits": [
          "AI 提取需要工作区逐次确认，结果需人工核对。",
          "容量单位为毫升，支持 0 至 100000 毫升及最多三位小数，按原值判定，不四舍五入。",
          "每个杯号在清单中只能出现一次，最多保存 400 条记录。缺测不计入合格或不合格。"
        ],
        "storage": "仅通过应用存储保存确认后的杯号、容量和判定。在线时保存到当前工作区的项目，独立 HTML 在当前浏览器中按导出版本分别保存。原始记录、AI 草稿、核对状态和筛选条件均为临时内容。",
        "questions": [],
        "architecture": {
          "ai": {
            "input": "页面显示的提取指令和用户粘贴的原始记录。",
            "output": "每行一只杯子的纯文本草稿，包含杯号和毫升容量，无法确定的字段留空。",
            "purpose": "从随手记录中提取杯号和实测容量，保留缺测情况。"
          },
          "flow": "粘贴记录并确认 AI 请求，得到可编辑草稿，逐杯修正杯号和容量，自动预览判定，勾选核对完成后保存到验收清单。",
          "modules": [
            "粘贴原始记录与 AI 提取",
            "逐杯核对和手动补录",
            "容量判定与确认保存",
            "已确认验收记录与筛选"
          ],
          "audience": "负责测量、核对和验收杯子的陶艺班师生。",
          "recovery": "AI 不可用、拒绝或失败时保留原文和已有草稿，可以直接手工录入。格式错误、杯号重复或容量无效时指出对应行，修正后重新核对。"
        }
      },
      "files": {
        "js": "const $=id=>document.getElementById(id),source=$('source'),draft=$('draft'),verified=$('verified'),save=$('save');let records=[],ready=true,busy=false,pending=null,rows=[],valid=false;const notes=source.closest('section'),work=document.querySelector('.work'),ledgerPanel=document.querySelector('.ledger'),main=document.querySelector('main'),entry=$('entry').textContent;let access;$('jump').onclick=()=>$('search').focus();function syncAccess(){const enabled=!!window.appAI?.available;if(enabled===access)return;access=enabled;document.body.classList.toggle('manual',!enabled);$('aiTools').hidden=!enabled;$('jump').hidden=enabled;$('entry').textContent=enabled||notes.hidden?entry:'填写杯号和容量（毫升）';if(enabled){work.prepend(notes);main.append(ledgerPanel)}else{work.append(ledgerPanel);main.append(notes);pending=null}controls()}syncAccess();setInterval(syncAccess,500);try{records=window.appStore.get('cups',[]);if(!Array.isArray(records))throw Error()}catch{ready=false;records=[];$('msg').textContent='无法读取验收簿，请重新打开后再保存。'}const judge=n=>n===null?'缺测':n>=295&&n<=305?'合格':'不合格';function el(tag,text,cls){const node=document.createElement(tag);node.textContent=text;if(cls)node.className=cls;return node}function badge(s,text=s){return el('span',text,'tag '+({'合格':'ok','不合格':'bad','缺测':'missing'}[s]))}function stats(box,data){const line=el('div','','stats');for(const s of ['合格','不合格','缺测'])line.append(badge(s,s+' '+data.filter(r=>r.status===s).length));box.append(line)}function table(box,data,empty){if(!data.length){box.append(el('p',empty,'empty'));return}const scroll=el('div','','scroll'),t=document.createElement('table'),head=t.createTHead().insertRow();for(const title of ['杯号','容量 (mL)','判定'])head.append(el('th',title));const body=t.createTBody();for(const r of data){const tr=body.insertRow();tr.insertCell().textContent=r.id;tr.insertCell().textContent=r.ml===null?'—':String(r.ml);tr.insertCell().append(badge(r.status))}scroll.append(t);box.append(scroll)}function ledger(){const q=$('search').value.trim().toLowerCase(),s=$('filter').value;const list=records.filter(r=>r.id.toLowerCase().includes(q)&&(!s||r.status===s));$('total').textContent=records.length;$('summary').replaceChildren();stats($('summary'),records);$('records').replaceChildren();table($('records'),list,!ready?'读取失败，请重新打开。':records.length?'没有符合条件的杯子。':'暂无确认记录，核对保存后将在这里显示。')}function controls(){save.disabled=!ready||!valid||!verified.checked||busy||pending!==null;verified.disabled=!valid||busy||pending!==null;$('extract').disabled=!window.appAI?.available||busy||pending!==null;$('extract').textContent=busy?'正在提取…':'✧　AI 提取杯号和容量';source.readOnly=draft.readOnly=busy||pending!==null;$('replace').hidden=pending===null}function preview(){verified.checked=false;if(ready)$('msg').textContent='';const box=$('preview');box.replaceChildren();rows=[];const errors=[],ids=new Set(records.map(r=>r.id));draft.value.split(/\\r?\\n/).forEach((line,i)=>{if(!line.trim())return;const parts=line.split(/[|｜,，\\t]/).map(x=>x.trim()),[id,v]=parts;let err='';if(parts.length!==2)err='请用一条竖线分隔杯号和容量';else if(!id||id.length>24)err='杯号需填写 1–24 个字符';else if(ids.has(id))err='杯号重复或已保存，请核对';else if(v!==''&&(!/^\\d+(?:\\.\\d{1,3})?$/.test(v)||Number(v)>100000))err='请填写 0–100000 毫升，最多三位小数，缺测留空';if(err){errors.push('第 '+(i+1)+' 行：'+err);return}ids.add(id);const ml=v===''?null:Number(v);rows.push({id,ml,status:judge(ml)})});if(rows.length+records.length>400)errors.push('最多保存 400 条，请减少本次记录。');valid=rows.length>0&&!errors.length;for(const e of errors.slice(0,5))box.append(el('p',e,'error'));if(errors.length>5)box.append(el('p','另有 '+(errors.length-5)+' 处需要更正','error'));if(rows.length)stats(box,rows);if(rows.length||!errors.length)table(box,rows,'填写草稿后，在这里预览判定。');save.textContent=valid?'确认保存 '+rows.length+' 只杯子':'确认保存';controls()}source.addEventListener('input',()=>{$('count').textContent=source.value.length+' / 4000';$('aiMsg').textContent='';verified.checked=false;controls()});draft.addEventListener('input',preview);verified.addEventListener('change',controls);$('search').addEventListener('input',ledger);$('filter').addEventListener('change',ledger);function useResult(result){draft.value=result;$('aiMsg').textContent='已提取到草稿，请对照原文逐杯核对。';preview()}$('extract').addEventListener('click',async()=>{if(busy||pending!==null)return;const input=source.value,instruction=$('instruction').textContent,m=$('aiMsg');if(!input.trim()||input.length>4000){m.textContent='请填写 1–4000 字的原始记录。';return}if(!window.appAI?.available){m.textContent='当前无法使用 AI，请直接在核对区手工填写。';return}busy=true;verified.checked=false;controls();m.textContent='等待确认与提取，原有草稿将保留。';try{const result=await window.appAI.generate({instruction,input});if(typeof result!=='string'||!result.trim())throw Error();if(result.length>6000){m.textContent='提取结果超过 6000 字，请分批提取。';return}if(draft.value.trim()){pending=result;m.textContent='已获得新结果，请选择是否替换。'}else useResult(result)}catch{m.textContent='提取未完成，可能已取消或服务不可用。原文和草稿已保留，可重试或手写。'}finally{busy=false;controls()}});$('yes').addEventListener('click',()=>{const result=pending;pending=null;useResult(result)});$('no').addEventListener('click',()=>{pending=null;$('aiMsg').textContent='已保留原草稿。';controls()});save.addEventListener('click',()=>{if(save.disabled)return;const next=[...rows,...records],n=rows.length;const msg=$('msg');msg.className='';try{if(new TextEncoder().encode(JSON.stringify(next)).length>93000||window.appStore.set('cups',next)===false){msg.textContent='存储空间不足，未保存。草稿已保留，请减少记录后重试。';return}}catch{msg.textContent='保存失败，请检查存储空间后重试。草稿已保留。';return}records=next;draft.value=source.value='';$('count').textContent='0 / 4000';$('aiMsg').textContent='';$('filter').value=$('search').value='';preview();ledger();msg.className='success';msg.textContent='已添加 '+n+' 条验收记录，保存结果请查看页面提示。'});preview();ledger();",
        "css": "*{box-sizing:border-box}body{margin:0;background:#f5f2eb;color:#342e29;font:15px/1.6 system-ui,'Microsoft YaHei',sans-serif}main{max-width:1120px;margin:auto;padding:32px 28px 54px}header,.brand,.row,.filters,.meta,.agree,.stats{display:flex;align-items:center;gap:12px}header,.row,.meta{justify-content:space-between}header{margin-bottom:26px}.brand{gap:16px}h1,h2,p{margin:0}h1{font-family:serif;letter-spacing:2px;font-size:30px;line-height:1.3}.brand p,.hint,.meta,small,.standard span{color:#786e63;font-size:13px}.standard{display:grid;grid-template-columns:auto auto;align-items:center;column-gap:15px;border-left:3px solid #ad6344;padding-left:16px}.standard strong{font-size:23px;color:#93452d;letter-spacing:.5px}.standard span{grid-column:2}em{font-size:13px;font-style:normal}.work{display:grid;grid-template-columns:1fr 1.12fr;gap:20px;align-items:start}section{min-width:0;background:#fffefa;border:1px solid #e4ded3;border-radius:18px;padding:24px;box-shadow:0 3px 8px #4e341008}h2{font-size:19px;display:flex;align-items:center;gap:10px;margin-bottom:20px}b,#total{font-size:13px;background:#f6e8de;color:#974f35;padding:3px 9px;border-radius:8px;font-variant-numeric:tabular-nums}label{display:block;font-weight:600;font-size:14px;margin-bottom:7px}textarea,input,select,button{font:inherit;color:inherit;border:1px solid #dcd4c8;background:#fffefa;border-radius:10px;padding:10px 12px;max-width:100%}textarea{width:100%;resize:vertical;display:block;background:#fbfaf6;min-height:142px;line-height:1.75}#draft{font-family:ui-monospace,monospace;min-height:115px}::placeholder{color:#928b81}button{cursor:pointer;font-weight:600}button:hover:not(:disabled){background:#f4e7dd}button.primary{width:100%;background:#984b31;border-color:#984b31;color:white;padding:12px}button.primary:hover:not(:disabled){background:#78371f}button:disabled{opacity:.48;cursor:default}:focus-visible{outline:3px solid #be805a;outline-offset:2px}.meta,.hint{margin-top:7px}.instruction{margin:18px 0;padding:14px;background:#f6f2ea;border-radius:10px;font-size:13px;color:#685e52}.instruction p{margin-top:5px}.agree{font-weight:400;margin:16px 0;gap:8px}input[type=checkbox]{accent-color:#94472e;width:18px;height:18px;margin:0}.empty{text-align:center;padding:25px 10px;color:#81786e;font-size:14px;border-block:1px dashed #e3dbd0;margin-top:16px}.stats{flex-wrap:wrap;margin:16px 0 10px;gap:8px}.tag{display:inline-block;font-size:13px;padding:3px 10px;border-radius:20px;white-space:nowrap}.ok{color:#28634d;background:#e4f0e7}.bad{color:#a33c29;background:#fbe6df}.missing{color:#796128;background:#f5edd3}.scroll{max-height:330px;overflow:auto}table{border-collapse:collapse;width:100%;text-align:left;font-size:14px;table-layout:fixed}td,th{padding:10px 7px;border-bottom:1px solid #ede7de;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}th{position:sticky;top:0;background:#f6f3ed;font-size:12px;color:#746b60}td:last-child,th:last-child{text-align:right;width:80px}.ledger{margin-top:20px}.ledger h2{margin:0}.row{flex-wrap:wrap}.filters{gap:8px}.filters input{width:155px;min-width:0}.filters>*{font-size:14px;padding:8px 10px}[role=status]:not(:empty),.error,#replace{margin-top:12px;font-size:14px;color:#98472f;overflow-wrap:anywhere}#msg.success{color:#28634d}@media(max-width:760px){main{padding:20px 14px}.work{grid-template-columns:1fr;gap:14px}section{padding:18px}.ledger{margin-top:14px}header{align-items:flex-start;flex-wrap:wrap;margin-bottom:16px}h1{font-size:25px}.standard{display:flex;flex-wrap:wrap;gap:4px 10px;padding-left:10px}.standard strong{font-size:18px}.filters{width:100%}.filters input{flex:1}.brand svg{width:46px;height:46px}}body:not(.manual) #review,.manual .assisted{display:none}.manual main>section{margin-top:16px}.manual main>section b{display:none}.manual .ledger{margin:0}#jump{margin-left:auto;padding:4px 8px;font-size:13px;color:#95482f;white-space:nowrap}@media(max-width:760px){.manual main{padding:10px}.manual header{gap:4px;margin-bottom:8px}.manual .brand p,.manual .standard small,.manual .standard span{display:none}.manual .brand{gap:6px}.manual .brand svg{width:30px;height:30px}.manual h1{font-size:18px}.manual .standard strong{font-size:15px}.manual section{padding:12px}.manual h2{font-size:16px;margin-bottom:6px}.manual #draft{min-height:90px;padding:6px;line-height:1.5}.manual .filters{flex-wrap:wrap}}",
        "html": "<main><header><div class=\"brand\"><svg viewBox=\"0 0 58 58\" width=\"54\" height=\"54\" aria-hidden=\"true\"><rect width=\"58\" height=\"58\" rx=\"17\" fill=\"#95482f\"/><g fill=\"none\" stroke=\"#fff5df\" stroke-width=\"2.3\"><ellipse cx=\"25\" cy=\"17\" rx=\"14\" ry=\"4\"/><path d=\"M11 17l3 21q11 8 22 0l3-21M39 21c15-3 11 14-2 13M14 29q11 5 23 0M17 44h16\"/></g></svg><div><h1>陶杯验收簿</h1><p>陶艺班 · 容量检验</p></div></div><div class=\"standard\"><small>验收标准</small><strong>300 ± 5 <em>毫升</em></strong><span>295–305 毫升均合格</span></div></header><div class=\"work\"><section><h2><b>01</b> 随手记录</h2><label for=\"source\">粘贴测量原文</label><textarea id=\"source\" maxlength=\"4000\" placeholder=\"例如：A01 量出来 298 毫升，A02 还没测，A03 是 307 毫升。\"></textarea><div class=\"meta\"><span>请勿输入敏感信息</span><span id=\"count\">0 / 4000</span></div><div hidden id=\"aiTools\"><div class=\"instruction\"><strong>发送给 AI 的指令</strong><p id=\"instruction\">提取原文中每只杯子的杯号和实测容量，按原顺序每行输出“杯号|容量”。容量只写毫升数值，明确的升换算成毫升。缺测、单位或数值不明确时容量留空，杯号不明时杯号留空。不要猜测、补编号、合并重复记录或判定合格。只输出数据行，不加标题、解释或代码围栏。</p></div><button id=\"extract\" class=\"primary\">✧　AI 提取杯号和容量</button><p class=\"hint\">仅发送上方指令与原文，每次都需确认。</p><p role=\"status\" id=\"aiMsg\"></p><div id=\"replace\" hidden><p>新结果将替换当前草稿。</p><button id=\"yes\">替换草稿</button> <button id=\"no\">保留原稿</button></div></div></section><section><h2><span class=\"assisted\"><b>02</b> 核对验收单</span><span id=\"review\">手工核对验收单</span><button hidden id=\"jump\">已存记录</button></h2><label id=\"entry\" for=\"draft\">提取草稿 · 可直接手写</label><textarea id=\"draft\" maxlength=\"6000\" spellcheck=\"false\" placeholder=\"A01|298&#10;A02|&#10;A03|307\"></textarea><p class=\"hint\">每行填写 杯号|容量（毫升），缺测请保留竖线并留空。也可用逗号或制表符分隔。</p><div id=\"preview\" aria-live=\"polite\"></div><label class=\"agree\"><input type=\"checkbox\" id=\"verified\"> 我已逐杯核对杯号和容量</label><button id=\"save\" class=\"primary\" disabled>确认保存</button><small>在线时保存到当前工作区的项目，独立 HTML 在当前浏览器中按导出版本分别保存。</small><p id=\"msg\" role=\"status\"></p></section></div><section class=\"ledger\"><div class=\"row\"><h2>已确认记录 <span id=\"total\">0</span></h2><div class=\"filters\"><input id=\"search\" type=\"search\" placeholder=\"查找杯号\" aria-label=\"查找杯号\"><select id=\"filter\" aria-label=\"筛选判定\"><option value=\"\">全部判定</option><option>合格</option><option>不合格</option><option>缺测</option></select></div></div><div id=\"summary\"></div><div id=\"records\"></div></section></main>"
      },
      "scenario": {
        "name": "手工核对边界值与缺测",
        "steps": [
          {
            "value": "B01|295\nB02|306\nB03|",
            "action": "fill",
            "selector": "#draft"
          },
          {
            "value": "缺测 1",
            "action": "contains",
            "selector": "#preview"
          },
          {
            "value": "",
            "action": "click",
            "selector": "#verified"
          },
          {
            "value": "",
            "action": "click",
            "selector": "#save"
          },
          {
            "value": "B02",
            "action": "contains",
            "selector": "#records"
          },
          {
            "value": "不合格 1",
            "action": "contains",
            "selector": "#summary"
          }
        ],
        "reopen": {
          "input": "",
          "target": ""
        }
      },
      "suggestions": [
        {
          "label": "缺测补登",
          "instruction": "在已确认记录的缺测行增加补登按钮，允许录入实测容量，预览判定并再次确认后更新原记录。"
        },
        {
          "label": "按批次验收",
          "instruction": "在核对验收单增加批次名称，保存时关联到每只杯子，已确认记录支持按批次筛选并统计合格率，缺测不纳入分母。"
        }
      ]
    }
  },
  "index": {
    "prompt": "用 AI 帮我搭一个发稿清单。稿子由我手写，逐条输入标题和预计发布日期，按日期自动排好，能按标题搜，刷新再来继续用。",
    "result": {
      "title": "发稿清单",
      "notes": "手动添加标题和预计发布日期，清单会自动排序并保存。试试输入标题关键词，或修改日期查看排序变化。",
      "blueprint": {
        "goal": "建立一份可持续使用的个人发稿清单，手动录入稿件标题和预计发布日期，自动按日期排列，随时搜索和修改。",
        "steps": [
          "填写稿件标题，选择预计发布日期，点击添加稿件。",
          "清单按日期从早到晚排列，同一天的稿件按录入顺序排列。",
          "输入标题关键词即时筛选，清空关键词恢复全部稿件。",
          "通过每条稿件的编辑或删除操作调整清单，删除前需确认。"
        ],
        "checks": [
          "添加两条日期不同的稿件后，较早的稿件显示在前。",
          "搜索部分标题时仅显示匹配的稿件，清空搜索后恢复全部。",
          "修改日期后稿件自动移动到对应位置。文稿删除确认后从清单消失。"
        ],
        "limits": [
          "仅管理发稿计划，不自动发布或撰写稿件。",
          "标题最多120个字符，预计发布日期精确到天，可记录过去的日期。",
          "存储容量有限，接近上限时需先删除不需要的记录。"
        ],
        "storage": "保存稿件标题、日期和标识。在线时保存到当前工作区的项目，独立 HTML 在当前浏览器中按导出版本分别保存。刷新后恢复已保存的稿件，搜索词和未提交的表单内容仅在本次打开期间保留。",
        "questions": [],
        "architecture": {
          "ai": null,
          "flow": "输入标题和日期后保存，清单立即按日期重新排列。输入搜索词可筛选标题，修改或删除后同步更新保存的清单。",
          "modules": [
            "录入和校验稿件标题、预计发布日期",
            "按发布日期升序排列并按标题搜索",
            "修改及删除已有稿件",
            "保存清单并在重新打开时恢复"
          ],
          "audience": "自己撰写稿件、安排发布日期的作者。",
          "recovery": "输入有误时保留表单并提示修正。保存失败时保留原清单和当前输入，允许重试。"
        }
      },
      "files": {
        "js": "const $=id=>document.getElementById(id);const key='postPlan';let items=[],editing=null,deleting=null,ready=true;const validDate=d=>typeof d==='string'&&/^\\d{4}-\\d{2}-\\d{2}$/.test(d)&&d.slice(0,4)!=='0000'&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;\nfunction load(){try{const data=window.appStore.get(key,[]);if(!Array.isArray(data)||!data.every(x=>x&&Number.isSafeInteger(x.id)&&typeof x.title==='string'&&x.title.trim()&&validDate(x.date))||new Set(data.map(x=>x.id)).size!==data.length)throw Error();items=data;ready=true;$('error').textContent='';return true}catch{ready=false;$('error').textContent='暂时无法读取清单。请重新打开，或再次提交以重试读取。';return false}}\nfunction commit(next,err){$('status').textContent='';try{if(new TextEncoder().encode(JSON.stringify(next)).length>92000||window.appStore.set(key,next)===false){err.textContent='清单容量不足，请缩短标题或删除不需要的稿件。';return false}items=next;$('status').textContent='清单已更新，保存结果请查看页面提示。 ';return true}catch{err.textContent='保存失败，原清单未更改，请重试。';return false}}\nfunction reset(){editing=null;$('entryForm').reset();$('formTitle').textContent='添加稿件';$('save').textContent='＋ 添加稿件';$('cancel').hidden=true;$('error').textContent=''}\nfunction action(label,fn){const b=document.createElement('button');b.type='button';b.textContent=label;b.addEventListener('click',fn);return b}\nfunction render(){const q=$('search').value.trim().toLowerCase();const shown=items.filter(x=>x.title.toLowerCase().includes(q)).sort((a,b)=>a.date.localeCompare(b.date)||a.id-b.id);$('records').replaceChildren();$('count').textContent=q?`${shown.length} / ${items.length}`:String(items.length);$('clear').hidden=!$('search').value;$('empty').hidden=shown.length>0;$('emptyTitle').textContent=!ready?'读取清单失败':q?'没有匹配的稿件':'还没有稿件';$('emptyText').textContent=!ready?'请重新打开后再试。':q?'换个关键词，或清空搜索查看全部稿件。':'在上方添加第一篇稿件，开始安排发稿日期。';for(const x of shown){const row=document.createElement('li'),date=document.createElement('time'),name=document.createElement('span'),buttons=document.createElement('div');date.dateTime=x.date;date.textContent=x.date;name.className='name';name.textContent=x.title;buttons.className='rowActions';buttons.append(action('编辑',()=>{editing=x.id;$('title').value=x.title;$('date').value=x.date;$('formTitle').textContent='编辑稿件';$('save').textContent='保存修改';$('cancel').hidden=false;$('error').textContent='';$('title').focus()}),action('删除',()=>{deleting=x.id;$('deleteName').textContent=x.title;$('deleteError').textContent='';$('confirm').showModal()}));row.append(date,name,buttons);$('records').append(row)}}\n$('entryForm').addEventListener('submit',e=>{e.preventDefault();const title=$('title').value.trim(),date=$('date').value,err=$('error');err.textContent='';if(!title||title.length>120){err.textContent='请填写标题，最多120个字符，不能只有空格。';return}if(!validDate(date)){err.textContent='请选择有效的预计发布日期，年份范围为0001至9999。';return}if(!ready){if(!load())return;render()}const next=editing===null?[...items,{id:items.reduce((m,x)=>Math.max(m,x.id),0)+1,title,date}]:items.map(x=>x.id===editing?{...x,title,date}:x);if(commit(next,err)){reset();$('search').value='';render()}});\n$('cancel').addEventListener('click',reset);$('search').addEventListener('input',render);$('clear').addEventListener('click',()=>{$('search').value='';render();$('search').focus()});$('keep').addEventListener('click',()=>$('confirm').close());$('remove').addEventListener('click',()=>{if(commit(items.filter(x=>x.id!==deleting),$('deleteError'))){if(editing===deleting)reset();$('confirm').close();render()}});load();render();",
        "css": "*{box-sizing:border-box}body{margin:0;background:#f5f6f2;color:#24382e;font:15px/1.6 -apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif}button,input{font:inherit;color:inherit}button{cursor:pointer;border:1px solid #d9e1da;background:white;border-radius:8px;padding:9px 15px;white-space:nowrap;font-weight:500}button:hover{background:#eef4ef}button:focus-visible,input:focus-visible{outline:3px solid #a8cdb8;outline-offset:2px}button:disabled{opacity:.5;cursor:default}[hidden]{display:none!important}.wrap{max-width:1020px;padding:52px 36px 32px;margin:auto}header,.heading,.toolbar,.search,.actions,.dialogActions{display:flex;align-items:center}header{gap:16px;margin-bottom:30px}.brand{display:grid;place-items:center;width:56px;height:56px;border-radius:16px;background:#205d48;color:#fff}.brand svg{width:36px}h1,h2,h3,p{margin:0}h1{font-size:30px;line-height:1.4;letter-spacing:1px}header p,#empty p,footer,dialog p{color:#6b7b71;font-size:14px}h2{font-size:18px;line-height:1.5}.entry,.list{background:white;border:1px solid #dfe5dd;border-radius:16px;box-shadow:0 3px 8px #253b2f04}.entry{padding:24px 26px;margin-bottom:24px}form{display:grid;grid-template-columns:minmax(0,1fr) minmax(175px,210px) auto;gap:16px;align-items:end;margin-top:17px}label{font-size:14px;font-weight:500;min-width:0}input{width:100%;min-width:0;border:1px solid #d5ded6;background:#fff;border-radius:8px;height:44px;padding:0 13px;font-size:15px;font-weight:400}label input{display:block;margin-top:7px}input::placeholder{color:#89968e}.actions,.dialogActions{gap:8px}.actions button{height:44px}.primary{background:#205d48;border-color:#205d48;color:#fff;padding-inline:21px}.primary:hover{background:#174835}#error,#deleteError{color:#a63e32;font-size:14px}#error:not(:empty),#deleteError:not(:empty){margin-top:12px}.list{overflow:hidden}.toolbar{justify-content:space-between;gap:16px;padding:22px 26px}.heading{gap:10px}#count{background:#eaf2ec;color:#286046;font-size:13px;padding:1px 9px;border-radius:20px;font-weight:600}.search{position:relative;width:270px}.search svg{position:absolute;width:19px;left:12px;stroke:#74877a;stroke-width:1.8;fill:none;stroke-linecap:round}.search input{padding:0 36px;height:40px;background:#fafbf9;font-size:14px}.search input::-webkit-search-cancel-button{display:none}#clear{position:absolute;right:4px;border:0;background:transparent;font-size:21px;padding:0 8px;color:#65786b}.columns,li{display:grid;grid-template-columns:190px minmax(0,1fr) 116px;gap:12px;align-items:center;padding:13px 26px}.columns{background:#f3f6f2;color:#62756a;font-size:13px;border-block:1px solid #e8ede7}.columns span:last-child{text-align:right;padding-right:10px}ul{list-style:none;margin:0;padding:0}li{min-height:74px;border-bottom:1px solid #edf0eb}li:last-child{border:0}li:hover{background:#fbfcfa}time{font-variant-numeric:tabular-nums;color:#38654e;font-size:14px;font-weight:500}.name{overflow-wrap:anywhere;white-space:pre-wrap;font-weight:500}.rowActions{display:flex;justify-content:flex-end;gap:3px}.rowActions button{border:none;background:transparent;padding:7px 9px;font-size:14px;color:#246249}.rowActions button:last-child{color:#956157}.rowActions button:hover{background:#edf3ee}#empty{text-align:center;padding:42px 16px 56px}#empty svg{width:108px}h3{font-size:17px;margin:10px 0 5px}footer{text-align:center;margin-top:18px;font-size:13px}dialog{border:1px solid #dce5de;border-radius:16px;padding:25px;width:min(380px,90vw);color:inherit}dialog::backdrop{background:#182c2455}dialog p{margin-top:10px;overflow-wrap:anywhere}#deleteName{font-size:16px;color:#253b30}.dialogActions{justify-content:flex-end;margin-top:24px}#remove{background:#a74338;color:white;border-color:#a74338}@media(max-width:800px){form{grid-template-columns:minmax(0,1fr) 190px}.actions{grid-column:1/-1}.columns,li{grid-template-columns:145px minmax(0,1fr) 110px}}@media(max-width:600px){.wrap{padding:25px 14px}header{margin:0 3px 22px;gap:12px}.brand{width:46px;height:46px;border-radius:13px}.brand svg{width:29px}h1{font-size:25px}header p{font-size:13px}.entry{padding:18px;margin-bottom:16px}form{grid-template-columns:minmax(0,1fr);gap:13px;margin-top:13px}.primary{flex:1}.toolbar{align-items:stretch;flex-direction:column;padding:18px;gap:13px}.search{width:100%}.columns{display:block;padding:9px 18px}.columns span:not(:first-child){display:none}li{padding:13px 18px;grid-template-columns:1fr auto;gap:4px 6px}.name{grid-column:1/-1;grid-row:1}.rowActions{grid-column:2;grid-row:2}time{font-size:13px}.rowActions button{padding:6px}#empty{padding:28px 16px 38px}#empty p{font-size:13px}}",
        "html": "<main class=\"wrap\">\n<header><div class=\"brand\"><svg viewBox=\"0 0 40 40\" aria-hidden=\"true\"><rect x=\"5\" y=\"7\" width=\"30\" height=\"29\" rx=\"6\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.3\"/><path d=\"M5 16h30M13 4v7M27 4v7M13 25l5 5 10-10\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg></div><div><h1>发稿清单</h1><p>按预计发布日期安排你的稿件</p></div></header>\n<section class=\"entry\" aria-labelledby=\"formTitle\"><h2 id=\"formTitle\">添加稿件</h2><form id=\"entryForm\" novalidate><label class=\"titleField\">稿件标题<input id=\"title\" type=\"text\" maxlength=\"120\" placeholder=\"输入稿件标题\" required></label><label>预计发布日期<input id=\"date\" type=\"date\" min=\"0001-01-01\" max=\"9999-12-31\" required></label><div class=\"actions\"><button id=\"save\" class=\"primary\" type=\"submit\">＋ 添加稿件</button><button id=\"cancel\" type=\"button\" hidden>取消编辑</button></div></form><p id=\"error\" role=\"alert\"></p></section>\n<section class=\"list\" aria-labelledby=\"listTitle\"><div class=\"toolbar\"><div class=\"heading\"><h2 id=\"listTitle\">稿件列表</h2><span id=\"count\">0</span></div><div class=\"search\"><svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><circle cx=\"10.5\" cy=\"10.5\" r=\"6.5\"/><path d=\"m16 16 5 5\"/></svg><input type=\"search\" id=\"search\" aria-label=\"按标题搜索\" placeholder=\"搜索稿件标题\"><button id=\"clear\" aria-label=\"清空搜索\" hidden>×</button></div></div>\n<div class=\"columns\"><span>预计发布日期 ↑</span><span>稿件标题</span><span>操作</span></div><ul id=\"records\"></ul>\n<div id=\"empty\"><svg viewBox=\"0 0 116 92\" aria-hidden=\"true\"><ellipse cx=\"58\" cy=\"81\" rx=\"45\" ry=\"5\" fill=\"#e9eee9\"/><g transform=\"rotate(-10 50 45)\"><rect x=\"24\" y=\"13\" width=\"52\" height=\"63\" rx=\"6\" fill=\"#dce9e0\" stroke=\"#9cbaa8\"/></g><rect x=\"36\" y=\"10\" width=\"54\" height=\"68\" rx=\"6\" fill=\"#fff\" stroke=\"#729882\" stroke-width=\"1.5\"/><path d=\"M47 26h31M47 36h23M47 46h28M47 56h17\" stroke=\"#b4cfbd\" stroke-width=\"3\" stroke-linecap=\"round\"/><path d=\"m69 64 23-27 7 6-23 27-10 3z\" fill=\"#e3b46a\" stroke=\"#ad8246\" stroke-linejoin=\"round\"/><path d=\"m66 73 3-9 7 6z\" fill=\"#466454\"/></svg><h3 id=\"emptyTitle\">还没有稿件</h3><p id=\"emptyText\">在上方添加第一篇稿件，开始安排发稿日期。</p></div>\n</section><footer><span id=\"status\" role=\"status\"></span><small>在线时保存到当前工作区的项目，独立 HTML 在当前浏览器中按导出版本分别保存。</small></footer>\n<dialog id=\"confirm\"><h2>删除这篇稿件？</h2><p id=\"deleteName\"></p><p>删除后无法恢复。</p><div class=\"dialogActions\"><button id=\"keep\">取消</button><button id=\"remove\">确认删除</button></div><p id=\"deleteError\" role=\"alert\"></p></dialog></main>"
      },
      "scenario": {
        "name": "添加稿件并保存清单",
        "steps": [
          {
            "value": "春日散步",
            "action": "fill",
            "selector": "#title"
          },
          {
            "value": "2027-03-18",
            "action": "fill",
            "selector": "#date"
          },
          {
            "value": "",
            "action": "click",
            "selector": "#save"
          },
          {
            "value": "春日散步",
            "action": "contains",
            "selector": "#records"
          },
          {
            "value": "2027-03-18",
            "action": "contains",
            "selector": "#records time"
          }
        ],
        "reopen": {
          "input": "#title",
          "target": "#records"
        }
      },
      "suggestions": [
        {
          "label": "增加发稿状态",
          "instruction": "在稿件列表中增加待发布和已发布状态，允许一键切换，并可按状态筛选，刷新后保留状态。"
        },
        {
          "label": "增加月历视图",
          "instruction": "在稿件列表上方增加列表和月历切换按钮，月历按预计发布日期展示稿件标题，支持查看上个月和下个月。"
        }
      ]
    }
  }
}
