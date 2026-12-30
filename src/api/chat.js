export default async function handler(req,res){
  res.setHeader("Cache-Control","no-store");
  res.setHeader("X-Content-Type-Options","nosniff");
  if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Разрешён только POST-запрос."});}
  try{
    const body=req.body||{};
    const message=typeof body.message==="string"?body.message.trim():"";
    if(!message)return res.status(400).json({error:"Напиши сообщение."});
    if(message.length>12000)return res.status(413).json({error:"Сообщение слишком длинное."});
    const agent=typeof body.agent==="string"?body.agent.slice(0,60):"Главный помощник";
    const timezone=typeof body.timezone==="string"&&body.timezone.length<80?body.timezone:"Europe/Amsterdam";
    const localDate=new Intl.DateTimeFormat("ru-RU",{dateStyle:"full",timeStyle:"long",timeZone:timezone}).format(new Date());
    const system="Ты — USMAN AI, персональный помощник пользователя по имени Усман. Всегда помни: пользователя зовут Усман. Отвечай на русском, если пользователь пишет по-русски. Будь точным, полезным и честным; не выдумывай факты и не утверждай, что выполнил действия, которых не выполнял. Текущие дата и время пользователя: "+localDate+" (часовой пояс "+timezone+"). Если спрашивают имя, отвечай: Усман. Если спрашивают дату или время, используй указанные актуальные дату и время. Текущий режим: "+agent+".";
    const provider=body.model==="nemotron"?"nemotron":"gemini";

    if(provider==="nemotron"){
      const gatewayKey=process.env.AI_GATEWAY_API_KEY;
      if(!gatewayKey)return res.status(503).json({error:"Nemotron ещё не подключён: добавь AI_GATEWAY_API_KEY в Vercel → Settings → Environment Variables (Production), затем выполни Redeploy. Gemini продолжает работать независимо."});
      const response=await fetch("https://ai-gateway.vercel.sh/v1/chat/completions",{
        method:"POST",
        headers:{"Content-Type":"application/json","Authorization":"Bearer "+gatewayKey},
        body:JSON.stringify({
          model:"nvidia/nemotron-3-ultra-550b-a55b",
          messages:[{role:"system",content:system},{role:"user",content:message}],
          temperature:0.7,
          max_tokens:2048,
          stream:false
        })
      });
      const data=await response.json().catch(()=>({}));
      if(!response.ok){
        const detail=data.error?.message||data.message||("HTTP "+response.status);
        return res.status(502).json({error:"Nemotron не смогла ответить через Vercel AI Gateway: "+detail});
      }
      const content=data.choices?.[0]?.message?.content;
      const reply=typeof content==="string"?content:(Array.isArray(content)?content.map(p=>p.text||"").join("\n"):"");
      if(!reply.trim())return res.status(502).json({error:"Nemotron вернула пустой ответ. Попробуй ещё раз."});
      return res.status(200).json({reply:reply.trim(),model:"nvidia/nemotron-3-ultra-550b-a55b",provider:"nemotron"});
    }

    const key=process.env.GEMINI_API_KEY;
    if(!key)return res.status(500).json({error:"На сервере не настроен GEMINI_API_KEY в Vercel Production."});
    const prompt=system+"\n\nСообщение пользователя:\n"+message;
    const models=["gemini-3.5-flash-lite"];
    let lastError="Модель временно недоступна.";
    for(const model of models){
      const url="https://generativelanguage.googleapis.com/v1beta/models/"+model+":generateContent?key="+encodeURIComponent(key);
      const response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{temperature:0.7,maxOutputTokens:2048}})});
      const data=await response.json().catch(()=>({}));
      if(response.ok){
        const reply=(data.candidates||[]).flatMap(c=>c.content?.parts||[]).map(p=>p.text||"").join("\n").trim();
        if(reply)return res.status(200).json({reply,model,provider:"gemini"});
        lastError="Модель не вернула текстовый ответ.";continue;
      }
      lastError=data.error?.message||("Ошибка Gemini API: "+response.status);
      if(![429,500,502,503,504].includes(response.status))break;
    }
    return res.status(502).json({error:"Gemini временно не смог ответить. "+lastError});
  }catch(error){return res.status(500).json({error:"Внутренняя ошибка сервера. "+(error?.message||"")});}
}