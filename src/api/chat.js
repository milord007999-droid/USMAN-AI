export default async function handler(req,res){
  res.setHeader("Cache-Control","no-store");
  res.setHeader("X-Content-Type-Options","nosniff");
  if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Разрешён только POST-запрос."});}
  try{
    const body=req.body||{};
    const message=typeof body.message==="string"?body.message.trim():"";
    if(!message)return res.status(400).json({error:"Напиши сообщение."});
    if(message.length>12000)return res.status(413).json({error:"Сообщение слишком длинное."});

    // Live weather via Open-Meteo; no API key required.
    const weatherIntent=/(погод|температур|прогноз погоды|дожд[ья]|снегопад|ветер)/i.test(message);
    if(weatherIntent){
      let city="";
      const patterns=[
        /(?:погод\w*|температур\w*|прогноз(?:\s+погоды)?)\s+(?:сейчас\s+)?(?:в|во|на)\s+([^?.,!;]+)/i,
        /(?:что там|как там)\s+(?:с\s+)?погод\w*\s+(?:в|во|на)\s+([^?.,!;]+)/i,
        /(?:в|во|на)\s+([А-ЯЁA-Z][А-ЯЁа-яёA-Za-z -]{1,50})\s+(?:сейчас\s+)?(?:какая\s+)?погод\w*/i
      ];
      for(const pattern of patterns){const match=message.match(pattern);if(match){city=match[1].trim().replace(/\\s+(сегодня|завтра|сейчас)$/i,"");break;}}
      if(!city){
        return res.status(200).json({reply:"Я могу показать актуальную погоду из интернета. Напиши город, например: «Какая погода в Грозном?»"});
      }
      const geoUrl="https://geocoding-api.open-meteo.com/v1/search?name="+encodeURIComponent(city)+"&count=1&language=ru&format=json";
      const geoResponse=await fetch(geoUrl);
      if(!geoResponse.ok)throw new Error("Сервис поиска города временно недоступен.");
      const geo=await geoResponse.json();
      const place=geo.results?.[0];
      if(!place)return res.status(200).json({reply:"Не удалось найти город «"+city+"». Проверь написание или укажи ближайший крупный город."});
      const forecastUrl="https://api.open-meteo.com/v1/forecast?latitude="+place.latitude+"&longitude="+place.longitude+"&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=1&timezone=auto";
      const forecastResponse=await fetch(forecastUrl);
      if(!forecastResponse.ok)throw new Error("Сервис прогноза погоды временно недоступен.");
      const forecast=await forecastResponse.json();
      const c=forecast.current||{};
      const d=forecast.daily||{};
      const descriptions={0:"ясно",1:"преимущественно ясно",2:"переменная облачность",3:"пасмурно",45:"туман",48:"изморозь и туман",51:"слабая морось",53:"морось",55:"сильная морось",56:"ледяная морось",57:"сильная ледяная морось",61:"небольшой дождь",63:"дождь",65:"сильный дождь",66:"ледяной дождь",67:"сильный ледяной дождь",71:"небольшой снег",73:"снег",75:"сильный снег",77:"снежная крупа",80:"небольшие ливни",81:"ливни",82:"сильные ливни",85:"снегопад",86:"сильный снегопад",95:"гроза",96:"гроза с небольшим градом",99:"гроза с сильным градом"};
      const label=descriptions[c.weather_code]||"условия уточняются";
      const location=[place.name,place.admin1,place.country].filter(Boolean).join(", ");
      const temp=Number.isFinite(c.temperature_2m)?Math.round(c.temperature_2m):"—";
      const feels=Number.isFinite(c.apparent_temperature)?Math.round(c.apparent_temperature):"—";
      const wind=Number.isFinite(c.wind_speed_10m)?Math.round(c.wind_speed_10m):"—";
      const humidity=Number.isFinite(c.relative_humidity_2m)?Math.round(c.relative_humidity_2m):"—";
      const max=d.temperature_2m_max?.[0],min=d.temperature_2m_min?.[0],rain=d.precipitation_probability_max?.[0];
      const dayText=Number.isFinite(max)&&Number.isFinite(min)?"\nЗа день: от "+Math.round(min)+" до "+Math.round(max)+" °C.":"";
      const rainText=Number.isFinite(rain)?"\nВероятность осадков: "+Math.round(rain)+"%.":"";
      return res.status(200).json({reply:"Актуальная погода: "+location+"\nСейчас: "+label+", "+temp+" °C.\nОщущается как: "+feels+" °C.\nВетер: "+wind+" км/ч. Влажность: "+humidity+"%."+dayText+rainText+"\nДанные получены из Open-Meteo." ,source:"open-meteo"});
    }

    const key=process.env.GEMINI_API_KEY;
    if(!key)return res.status(500).json({error:"На сервере не настроен GEMINI_API_KEY в Vercel Production."});
    const agent=typeof body.agent==="string"?body.agent.slice(0,60):"Главный помощник";
    const timezone=typeof body.timezone==="string"&&body.timezone.length<80?body.timezone:"Europe/Amsterdam";
    const localDate=new Intl.DateTimeFormat("ru-RU",{dateStyle:"full",timeStyle:"long",timeZone:timezone}).format(new Date());
    const system="Ты — USMAN AI, персональный помощник пользователя по имени Усман. Всегда помни: пользователя зовут Усман. Отвечай на русском, если пользователь пишет по-русски. Будь точным, полезным и честным; не выдумывай факты и не утверждай, что выполнил действия, которых не выполнял. Текущие дата и время пользователя: "+localDate+" (часовой пояс "+timezone+"). Если спрашивают имя, отвечай: Усман. Если спрашивают дату или время, используй указанные актуальные дату и время. Текущий режим: "+agent+".";
    const history=Array.isArray(body.history)?body.history.slice(-12).filter(x=>x&&["user","model"].includes(x.role)&&typeof x.text==="string"&&x.text.trim()).map(x=>({role:x.role,parts:[{text:x.text.trim().slice(0,3000)}]})):[];
    const contents=[...history,{role:"user",parts:[{text:message}]}];
    const model="gemini-3.5-flash-lite";
    const url="https://generativelanguage.googleapis.com/v1beta/models/"+model+":generateContent?key="+encodeURIComponent(key);
    const response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({systemInstruction:{parts:[{text:system}]},contents,generationConfig:{temperature:0.7,maxOutputTokens:2048}})});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)return res.status(502).json({error:"Gemini временно не смог ответить. "+(data.error?.message||("Ошибка Gemini API: "+response.status))});
    const reply=(data.candidates||[]).flatMap(c=>c.content?.parts||[]).map(p=>p.text||"").join("\n").trim();
    if(!reply)return res.status(502).json({error:"Модель не вернула текстовый ответ."});
    return res.status(200).json({reply,model});
  }catch(error){return res.status(500).json({error:"Не удалось получить данные. "+(error?.message||"Попробуй ещё раз.")});}
}