/* Optional review and local project storage. The image export remains the primary output. */
;(() => {
  let generation=0, worker=null, pending=null, sequence=0, projectId=null
  let excluded=[], beforeReview=[], projectURLs=[], saving=false, analysisRunning=false
  let reviewedPhotos=[], cachedSuggestions=[]
  const pause = () => new Promise(resolve=>setTimeout(resolve,0))
  const say = text => { element('photo-review-status').textContent=text }

  function stopAnalysis() {
    generation++
    analysisRunning=false
    worker?.terminate();worker=null
    if(pending)clearTimeout(pending.timer)
    pending?.reject(new Error('cancelled'));pending=null
  }
  function newProject() {
    stopAnalysis();projectId=null
    excluded.forEach(releasePhoto);excluded=[];beforeReview=[]
    reviewedPhotos=[];cachedSuggestions=[]
    element('restore-reviewed').hidden=true
    element('project-status').textContent=''
  }
  async function detect(photo) {
    if(!worker) {
      worker=new Worker('face-worker.js?v=2')
      worker.onmessage=({data})=>{
        if(pending?.id!==data.id)return
        const request=pending;pending=null;clearTimeout(request.timer)
        data.error?request.reject(new Error(data.error)):request.resolve(data.faces)
      }
      worker.onerror=()=>{if(pending)clearTimeout(pending.timer);pending?.reject(new Error('face worker unavailable'));pending=null}
    }
    const current=worker
    const bitmap=await createImageBitmap(photo.img)
    if(current!==worker){bitmap.close();throw new Error('cancelled')}
    return new Promise((resolve,reject)=>{
      const id=++sequence
      const timer=setTimeout(()=>{
        if(pending?.id!==id)return
        pending=null;current.terminate();if(worker===current)worker=null
        reject(new Error('face analysis timeout'))
      },20000)
      pending={id,resolve,reject,timer}
      current.postMessage({id,bitmap},[bitmap])
    })
  }
  function suggestions() {
    if(photos.length!==reviewedPhotos.length||photos.some((photo,i)=>photo!==reviewedPhotos[i])) {
      reviewedPhotos=photos.slice();cachedSuggestions=PhotoEngine.suggestions(photos)
    }
    return cachedSuggestions
  }
  function updateReview() {
    const n=suggestions().length
    element('review-photos').textContent=n?`사진 살펴보기 · 추천 ${n}장`:'사진 살펴보기'
    element('review-photos').disabled=!photos.length||loading||exporting
  }
  async function analyze() {
    if(!photos.length||loading||exporting||analysisRunning)return
    if(photos.every(photo=>photo.facesChecked)) {
      updateReview();say('얼굴 위치 확인 완료 · 단체사진과 대표로 고른 사진을 우선합니다.');return
    }
    const run=++generation
    analysisRunning=true
    updateReview()
    const batch=photos.slice()
    let completed=0, failed=false
    say('작품이 완성됐어요. 얼굴 위치와 사진 후보를 확인하고 있어요.')
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    for(const photo of batch) {
      if(run!==generation||loading||exporting)break
      try {
        if(!photo.facesChecked) {
          const faces=await detect(photo)
          if(run!==generation)break
          photo.faces=faces;photo.facesChecked=true
        }
      } catch { if(run!==generation)break;failed=true;break }
      completed++
      if(completed%10===0)say(`얼굴 위치 확인 ${completed} / ${batch.length}장 · 지금도 편집하고 저장할 수 있어요`)
      await pause()
    }
    if(run!==generation)return
    analysisRunning=false
    worker?.terminate();worker=null
    updateReview()
    say(failed?'얼굴 위치를 자동 확인하지 못했어요. 사진을 눌러 잘린 부분을 살펴볼 수 있어요.':'얼굴 위치 확인 완료 · 단체사진과 대표로 고른 사진을 우선합니다.')
    if(!loading&&!exporting)refresh()
  }

  function showOriginal(photo) {
    const dialog=element('inspect-photo'), image=element('inspect-image')
    const url=URL.createObjectURL(photo.file)
    image.src=url;element('inspect-name').textContent=photo.file.name
    dialog.addEventListener('close',()=>{image.removeAttribute('src');URL.revokeObjectURL(url)},{once:true})
    dialog.showModal()
  }
  element('review-photos').onclick=()=>{
    const candidates=suggestions()
    const list=element('review-list');list.replaceChildren()
    element('review-empty').hidden=Boolean(candidates.length)
    const boxes=[]
    const update=()=>{
      const n=boxes.filter(entry=>entry.input.checked).length
      element('apply-review').textContent=`선택한 ${n}장 빼기`
      element('apply-review').disabled=!n||n>=photos.length
    }
    for(const item of candidates) {
      const card=document.createElement('article');card.className='review-card'
      const label=document.createElement('label'),input=document.createElement('input')
      input.type='checkbox';input.checked=item.kind==='similar'&&!item.photo.lead
      input.onchange=update
      const text=document.createElement('span');text.textContent=item.reason
      label.append(input,text);card.append(label)
      const pair=document.createElement('div');pair.className='review-pair'
      for(const [photo,caption] of [[item.photo,'제외 후보'],...(item.match?[[item.match,'남길 비교 사진']]:[])]) {
        const button=document.createElement('button');button.type='button';button.className='review-image'
        const image=new Image();image.src=photo.url;image.alt=photo.file.name
        const title=document.createElement('span');title.textContent=caption
        button.append(image,title);button.onclick=()=>showOriginal(photo);pair.append(button)
      }
      card.append(pair);list.append(card);boxes.push({input,photo:item.photo})
    }
    update()
    element('apply-review').onclick=()=>{
      const chosen=new Set(boxes.filter(entry=>entry.input.checked).map(entry=>entry.photo))
      if(!chosen.size||chosen.size>=photos.length)return
      stopAnalysis()
      if(!excluded.length)beforeReview=photos.slice()
      const kept=photos.filter(photo=>!chosen.has(photo))
      excluded.push(...photos.filter(photo=>chosen.has(photo)))
      photos.splice(0,photos.length,...kept)
      selectPhoto(undefined);showPhotos();refresh();updateReview()
      element('restore-reviewed').hidden=false
      element('photo-review-dialog').close()
      say(`${chosen.size}장을 작품에서 뺐어요. 원본은 그대로이며 되돌릴 수 있어요.`)
      analyze()
    }
    element('photo-review-dialog').showModal()
  }
  element('keep-all').onclick=()=>element('photo-review-dialog').close()
  element('restore-reviewed').onclick=()=>{
    if(photos.length+excluded.length>MAX_PHOTOS){showStatus('되돌리면 500장을 넘습니다. 추가한 사진을 먼저 정리해 주세요.');return}
    const active=new Set([...photos,...excluded])
    const original=new Set(beforeReview)
    const restored=[...beforeReview.filter(p=>active.has(p)),...photos.filter(p=>!original.has(p)),...excluded.filter(p=>!original.has(p))]
    photos.splice(0,photos.length,...restored);excluded=[];beforeReview=[]
    element('restore-reviewed').hidden=true
    showPhotos();refresh();updateReview();analyze()
  }

  // Each transaction is atomic, including replacements of an existing project.
  // Quota errors leave the previous saved record intact.
  function database() {
    return new Promise((resolve,reject)=>{
      const request=indexedDB.open('picolla-projects',1)
      request.onupgradeneeded=()=>request.result.createObjectStore('projects',{keyPath:'id'})
      request.onsuccess=()=>resolve(request.result)
      request.onerror=()=>reject(request.error)
      request.onblocked=()=>reject(new Error('storage blocked'))
    })
  }
  async function transact(mode,action) {
    const db=await database()
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('projects',mode)
      let request
      try{request=action(tx.objectStore('projects'))}catch(error){db.close();reject(error);return}
      tx.oncomplete=()=>{db.close();resolve(request.result)}
      tx.onabort=tx.onerror=()=>{db.close();reject(tx.error||new Error('storage unavailable'))}
    })
  }
  function projectPhoto(photo) {
    return {file:photo.file,name:photo.file.name,lastModified:photo.file.lastModified,path:photo.file.webkitRelativePath,
      previewBlob:photo.previewBlob,originalWidth:photo.originalWidth,originalHeight:photo.originalHeight,
      exifDate:photo.exifDate,analysis:photo.analysis,faces:photo.faces,facesChecked:photo.facesChecked,
      whole:photo.whole,cropX:photo.cropX,cropY:photo.cropY,manualCrop:photo.manualCrop,lead:photo.lead}
  }
  element('save-project').onclick=()=>{
    if(!photos.length||loading||exporting)return
    element('project-name-input').value=element('title').value.trim()||projectName||'나의 한 장'
    element('project-save-note').textContent='원본 사진과 편집 내용을 이 기기의 브라우저에 보관합니다. 브라우저 데이터를 지우면 보관한 작품도 지워집니다.'
    element('save-project-dialog').showModal()
  }
  element('confirm-save-project').onclick=async()=>{
    if(saving||loading||exporting||!photos.length)return
    saving=true;const button=element('confirm-save-project');button.disabled=true
    const identity=photos[0], id=projectId||globalThis.crypto?.randomUUID?.()||`project-${Date.now()}-${Math.random().toString(36).slice(2)}`
    const record={version:1,id,name:element('project-name-input').value.trim().slice(0,80)||'나의 한 장',
      updated:Date.now(),settings:snapshot(),photos:photos.map(projectPhoto),count:photos.length}
    element('project-save-note').textContent='사진과 편집 내용을 보관하고 있어요…'
    try {
      const thumb=document.createElement('canvas');thumb.width=360;thumb.height=Math.round(preview.height/preview.width*360)
      thumb.getContext('2d').drawImage(preview,0,0,thumb.width,thumb.height)
      record.thumbnail=await new Promise(resolve=>thumb.toBlob(resolve,'image/jpeg',.8))
      if(!record.thumbnail||record.photos.some(p=>!p.previewBlob))throw new Error('incomplete project')
      await transact('readwrite',store=>store.put(record))
      if(photos[0]===identity){projectId=id;projectName=record.name;refresh()}
      element('save-project-dialog').close()
      element('project-status').textContent='이 브라우저에 보관했어요. ‘내 작품’에서 다시 열 수 있어요.'
    } catch {
      element('project-save-note').textContent='보관하지 못했어요. 기기의 저장 공간이나 브라우저의 저장 허용 상태를 확인해 주세요. 현재 작업과 이전 보관본은 그대로입니다.'
    } finally {saving=false;button.disabled=false}
  }
  async function openProject(id) {
    if(loading||exporting)return
    let record
    try {record=await transact('readonly',store=>store.get(id))}
    catch {element('projects-status').textContent='보관한 작품을 읽지 못했어요. 다시 시도해 주세요.';return}
    if(!record||record.version!==1||!record.photos.length||record.photos.length>MAX_PHOTOS){element('projects-status').textContent='이 작품을 열 수 없어요.';return}
    const run=beginImport('replace')
    if(!run)return
    let committed=false
    try {
      let next=0,done=0
      run.loaded=new Array(record.photos.length)
      await Promise.all(Array.from({length:3},async()=>{
        while(next<record.photos.length) {
          assertImport(run)
          const index=next++, saved=record.photos[index]
          const url=URL.createObjectURL(saved.previewBlob),img=new Image()
          try {
            img.src=url
            await withTimeout(()=>img.decode(),decodeTimeout,'보관한 사진을 읽지 못했습니다.',run.controller.signal)
            assertImport(run)
            const file=new File([saved.file],saved.name,{type:saved.file.type,lastModified:saved.lastModified})
            if(saved.path)Object.defineProperty(file,'webkitRelativePath',{value:saved.path})
            run.loaded[index]={...saved,file,img,url}
            done++;setImportProgress(run,'보관한 작품을 열고 있어요',record.name,done,record.photos.length)
          } catch(error){img.src='';URL.revokeObjectURL(url);throw error}
        }
      }))
      assertImport(run)
      newProject();photos.splice(0).forEach(releasePhoto);resetProjectSettings()
      photos.push(...run.loaded);run.loaded=[];committed=true
      projectId=record.id;projectName=record.name;exampleProject=false
      restore(record.settings);history.splice(1);history.push(snapshot());position=1;updateHistory()
      showFolders([]);showPhotos()
      element('projects-dialog').close();finishImport(run);enterEditor()
      element('project-status').textContent='보관한 작품을 열었어요. 사진을 추가한 뒤 다시 보관할 수 있어요.'
      analyze()
    } catch(error) {
      if(error.name!=='AbortError')showStatus('작품을 열지 못했습니다. 기존 작업은 그대로입니다.')
      run.controller.abort()
    } finally {
      if(!committed)run.loaded.forEach(releasePhoto)
      run.loaded=[];finishImport(run)
    }
  }
  async function showProjects() {
    if(loading||exporting)return
    const dialog=element('projects-dialog'),list=element('projects-list')
    projectURLs.forEach(URL.revokeObjectURL);projectURLs=[];list.replaceChildren()
    element('projects-status').textContent='보관한 작품을 찾고 있어요…'
    if(!dialog.open)dialog.showModal()
    try {
      const records=await transact('readonly',store=>store.getAll())
      element('projects-status').textContent=records.length?'이 기기의 브라우저에 보관한 작품입니다.':'아직 보관한 작품이 없어요. 편집 화면의 ‘작품 보관’을 눌러 남겨 보세요.'
      for(const record of records.sort((a,b)=>b.updated-a.updated)) {
        const card=document.createElement('article');card.className='project-card'
        const open=document.createElement('button');open.className='project-open';open.type='button'
        const image=new Image(),url=URL.createObjectURL(record.thumbnail);projectURLs.push(url);image.src=url;image.alt=''
        const title=document.createElement('strong');title.textContent=record.name
        const meta=document.createElement('span');meta.textContent=`${record.count}장 · ${new Date(record.updated).toLocaleDateString('ko-KR')}`
        open.append(image,title,meta);open.onclick=()=>openProject(record.id)
        const remove=document.createElement('button');remove.type='button';remove.className='quiet';remove.textContent='보관함에서 삭제'
        remove.onclick=async()=>{
          if(remove.dataset.confirm!=='yes'){remove.dataset.confirm='yes';remove.textContent='이 보관본 삭제 확인';return}
          try{await transact('readwrite',store=>store.delete(record.id));if(projectId===record.id)projectId=null;showProjects()}
          catch{element('projects-status').textContent='삭제하지 못했습니다. 다시 시도해 주세요.'}
        }
        card.append(open,remove);list.append(card)
      }
    } catch {element('projects-status').textContent='이 브라우저에서 보관함을 열 수 없어요. 이미지 저장은 계속 사용할 수 있습니다.'}
  }
  element('open-projects').onclick=showProjects
  element('projects-dialog').addEventListener('close',()=>{projectURLs.forEach(URL.revokeObjectURL);projectURLs=[]})
  for(const button of document.querySelectorAll('[data-quick-layout]')) button.onclick=()=>{
    if(loading||exporting||!photos.length)return
    element('layout').value=button.dataset.quickLayout;commit();revealCanvas()
  }
  window.picollaWorkspace={stopAnalysis,newProject,analyze,updateReview,openProject}
})()
