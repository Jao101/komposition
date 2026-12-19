// Abfahrtstafel (#/abfahrten, #/abfahrten/<Bahnhof>, Kurzbefehl im Manifest): dieselbe Tafel wie beim Check-in.
// Sucht den Bahnhof in der Nähe (GPS), zeigt Abfahrten mit Verspätung, Gleisänderung, Ausfall und Auslastung; Antippen checkt ein.
import { checkinView } from "./checkin.js";

export const boardView = (name) => checkinView(name, { board: true });
