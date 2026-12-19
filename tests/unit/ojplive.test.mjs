import test from "node:test";
import assert from "node:assert/strict";
import { parseTripLive, tripLiveXML } from "../../supabase/functions/timetable/ojp.js";

// Aufbau nach OJP 2.0 (TripInfoResult mit PreviousCall/OnwardCall, Service, Situations im Kontext). Nicht gegen eine echte Antwort geprüft.
const call = (tag, o, name, ref, arr, arrEst, dep, depEst, q, qe, extra = "") => `<ojp:${tag}><siri:StopPointRef>${ref}</siri:StopPointRef><ojp:StopPointName><ojp:Text>${name}</ojp:Text></ojp:StopPointName>
  ${q ? `<ojp:PlannedQuay><ojp:Text>${q}</ojp:Text></ojp:PlannedQuay>` : ""}${qe ? `<ojp:EstimatedQuay><ojp:Text>${qe}</ojp:Text></ojp:EstimatedQuay>` : ""}
  ${arr ? `<ojp:ServiceArrival><ojp:TimetabledTime>${arr}</ojp:TimetabledTime>${arrEst ? `<ojp:EstimatedTime>${arrEst}</ojp:EstimatedTime>` : ""}</ojp:ServiceArrival>` : ""}
  ${dep ? `<ojp:ServiceDeparture><ojp:TimetabledTime>${dep}</ojp:TimetabledTime>${depEst ? `<ojp:EstimatedTime>${depEst}</ojp:EstimatedTime>` : ""}</ojp:ServiceDeparture>` : ""}
  <ojp:Order>${o}</ojp:Order>${extra}</ojp:${tag}>`;
const XML = `<?xml version="1.0"?><siri:OJP xmlns:siri="http://www.siri.org.uk/siri" xmlns:ojp="http://www.vdv.de/ojp"><siri:OJPResponse><siri:ServiceDelivery><ojp:OJPTripInfoDelivery>
<ojp:TripInfoResponseContext><ojp:Situations><ojp:PtSituation><siri:Summary>Bauarbeiten</siri:Summary><siri:Description>Zwischen Thalwil und Zug Ersatzbusse.</siri:Description></ojp:PtSituation>
<ojp:PtSituation><siri:Summary>Bauarbeiten</siri:Summary><siri:Description>Zwischen Thalwil und Zug Ersatzbusse.</siri:Description></ojp:PtSituation></ojp:Situations></ojp:TripInfoResponseContext>
<ojp:TripInfoResult>
${call("PreviousCall", 1, "Rapperswil", "8503110", null, null, "2026-12-19T13:48:00Z", "2026-12-19T13:49:00Z", "4", null)}
${call("OnwardCall", 3, "Meilen", "8503104", "2026-12-19T14:04:00Z", "2026-12-19T14:07:00Z", "2026-12-19T14:05:00Z", "2026-12-19T14:08:00Z", "1", null, "<ojp:NotServicedStop>true</ojp:NotServicedStop>")}
${call("OnwardCall", 2, "Stäfa", "8503106", "2026-12-19T13:56:00Z", "2026-12-19T13:58:00Z", "2026-12-19T13:57:00Z", "2026-12-19T13:59:00Z", "2", "3")}
${call("OnwardCall", 4, "Zürich HB", "8503000", "2026-12-19T14:18:00Z", "2026-12-19T14:22:00Z", null, null, "21", null)}
<ojp:Service><ojp:OperatingDayRef>2026-12-19</ojp:OperatingDayRef><ojp:JourneyRef>ch:1:sjyid:100001:18566-001</ojp:JourneyRef><ojp:Cancelled>false</ojp:Cancelled></ojp:Service>
</ojp:TripInfoResult></ojp:OJPTripInfoDelivery></siri:ServiceDelivery></siri:OJPResponse></siri:OJP>`;

test("parseTripLive: Halte der Reihe nach, Echtzeit, Gleisänderung, Ausfall, Meldungen", () => {
  const r = parseTripLive(XML);
  assert.deepEqual(r.calls.map((c) => c.name), ["Rapperswil", "Stäfa", "Meilen", "Zürich HB"]);
  const st = r.calls[1];
  assert.equal(st.quay, "3"); assert.equal(st.quayPlan, "2"); assert.equal(st.arrEst, "2026-12-19T13:58:00Z");
  assert.equal(r.calls[2].notServiced, true); assert.equal(r.calls[0].notServiced, false);
  assert.equal(r.cancelled, false);
  assert.equal(r.situations.length, 1); assert.equal(r.situations[0].summary, "Bauarbeiten");
});

test("parseTripLive: ohne Halte null; Anfrage enthält Echtzeit und Meldungen", () => {
  assert.equal(parseTripLive("<OJP></OJP>"), null);
  const q = tripLiveXML("ch:1:sjyid:x", "2026-12-19");
  assert.match(q, /<IncludeCalls>true<\/IncludeCalls>/); assert.match(q, /<IncludeSituationsContext>true</); assert.match(q, /ch:1:sjyid:x/);
});
