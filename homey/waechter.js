// HomeyScript: Teleskop-Wächter, Hitzeschutz und Zahlen für den Wochenrückblick.
// Läuft jede Minute, meldet dem Astro-Sammler (umbrel/astro) den Stand im Haus und schaltet, was er zurückgibt.
// Advanced Flow: "Alle 1 Minuten" > "Code ausführen, gib Text-Tag zurück" (dieses Skript)
//   > "Ergebnis enthält ein Leerzeichen" > "Push-Benachrichtigung senden" mit dem Tag "Ergebnis"
//   > zusätzlich "Ergebnis enthält Dringend" > Echo spricht den Text
return (async () => {
  const SAMMLER = 'http://IP-DES-SAMMLERS:8097';
  const ORT = [51.16, 10.45];
  const ZONE = 'Europe/Berlin';
  const PROBE = false; // true: nichts schalten, nur ausgeben

  const DARF = ['dim', 'light_mode', 'light_hue', 'light_saturation', 'windowcoverings_set'];
  const alle = Object.values(await Homey.devices.getDevices()).filter(d => d.available !== false);
  const wert = (d, c) => d.capabilitiesObj?.[c]?.value;
  const hat = (d, c) => Boolean(d.capabilitiesObj?.[c]);
  const raum = d => d.name.trim();
  const lampen = alle.filter(d => hat(d, 'onoff') && ((d.virtualClass || d.class) === 'light' || /licht|lampe/i.test(d.name))).map(d => ({
    id: d.id, an: wert(d, 'onoff') === true,
    // Weiße Streifen melden zwar einen Farbton, leuchten aber nur im Weiß-Betrieb
    farbe: hat(d, 'light_hue') && raum(d) !== 'Wand', hue: wert(d, 'light_hue'), sat: wert(d, 'light_saturation'), dim: wert(d, 'dim'), mode: wert(d, 'light_mode')
  }));
  const rollos = alle.filter(d => hat(d, 'windowcoverings_set')).map(d => ({ id: d.id, pos: wert(d, 'windowcoverings_set') }));
  const musik = alle.filter(d => wert(d, 'speaker_playing') === true && wert(d, 'speaker_track')).map(d => ({ titel: wert(d, 'speaker_track'), von: wert(d, 'speaker_artist') || '', ort: raum(d) }));
  const strom = alle.reduce((a, d) => a + (Number(wert(d, 'meter_power')) || 0), 0);
  const uhr = new Date().toLocaleTimeString('de-DE', { timeZone: ZONE, hour: '2-digit', minute: '2-digit', hour12: false });

  let r;
  try {
    const a = await fetch(`${SAMMLER}/puls`, { method: 'POST', headers: { 'X-HomePlan': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ ort: ORT, uhr, lampen, rollos, musik, strom }) });
    if (!a.ok) return '';
    r = await a.json();
  } catch { r = { astro: false, hitze: false, tun: [], text: '', laut: false }; } // Sammler aus: alles wie ohne Wächter

  if (PROBE) return JSON.stringify({ uhr, lampen: lampen.length, rollos: rollos.length, musik, strom, antwort: r });

  // Zwei Variablen für andere Flows: Flurlicht (Astro_Modus) und alter Hitzeschutz (Hitzeschutz_Sonne)
  const logik = Object.values(await Homey.logic.getVariables());
  for (const [name, value] of [['Astro_Modus', r.astro], ['Hitzeschutz_Sonne', r.hitze]]) {
    const v = logik.find(x => x.name === name);
    if (v && v.value !== value) await Homey.logic.updateVariable({ id: v.id, variable: { value } });
  }
  const eigene = new Set([...lampen, ...rollos].map(d => d.id));
  for (const x of r.tun) {
    if (!eigene.has(x.id)) continue;
    const d = alle.find(y => y.id === x.id);
    for (const [cap, value] of x.werte) {
      if (!DARF.includes(cap) || !hat(d, cap) || value === null) continue;
      try { await Homey.devices.setCapabilityValue({ deviceId: x.id, capabilityId: cap, value }); } catch (e) { log(d.name, cap, e.message); }
    }
  }
  return r.text ? (r.laut ? `Dringend: ${r.text}` : r.text) : '';
})();
