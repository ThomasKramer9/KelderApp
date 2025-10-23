# Slimme Kelder

Een lichte webapplicatie om samen voorraad bij te houden via gedeelde voorraad-ID's. Gebruik de ingebouwde barcode scanner op je telefoon (of voer handmatig in) om producten snel in en uit te boeken.

## Functies

- ✅ Gedeelde voorraad met unieke voorraad-ID's
- ✅ Live barcode scanning via de devicecamera (BarcodeDetector API)
- ✅ Handmatige invoer als fallback
- ✅ Realtime synchronisatie met alle verbonden apparaten via Server-Sent Events
- ✅ Overzichtelijke voorraadlijst met directe plus/min-knoppen

## Vereisten

- [Node.js](https://nodejs.org/) 18 of hoger (maakt gebruik van de ingebouwde `fetch` API, er zijn geen extra npm-pakketten nodig)
- Een moderne browser met ondersteuning voor de [Barcode Detector API](https://developer.mozilla.org/en-US/docs/Web/API/Barcode_Detection_API) voor live scanning (Chrome/Edge op Android). Andere browsers kunnen de handmatige invoer gebruiken.

## Installatie en starten

1. Installeer afhankelijkheden (er zijn geen externe npm-pakketten nodig):

   ```bash
   npm install
   ```

2. Start de server (die ook de statische client levert):

   ```bash
   npm start
   ```

3. Open de app via [http://localhost:4000](http://localhost:4000) in je browser.

## Gebruik

1. Kies een bestaande voorraad-ID of maak een nieuwe aan op het welkomstscherm.
2. Deel het voorraad-ID met huisgenoten zodat iedereen dezelfde voorraad ziet.
3. Gebruik het tabblad **Scan** om producten met de camera te scannen. Nieuwe producten vragen om een naam, bestaande producten kun je direct +1/-1 boeken.
4. In het tabblad **Mijn voorraad** zie je alle artikelen en kun je handmatig corrigeren met de plus/min-knoppen. Aanpassingen van anderen verschijnen realtime.

## Opbouw project

```
server/        Node.js server met API, realtime stream en statische hosting
client/        Pure HTML/CSS/JS frontend zonder bundler
```

## Veelgestelde vragen

### Wat als mijn browser geen BarcodeDetector ondersteunt?

Je ziet een waarschuwing en kunt de handmatige invoer gebruiken: voer een barcode en productnaam in om artikelen toe te voegen of aan te passen.

### Waar wordt de data opgeslagen?

De data leeft in het geheugen van de server zolang het proces draait. Voor demo/doeleinden kun je zo meteen aan de slag zonder database. Voeg eenvoudig persistente opslag toe door `server/index.js` uit te breiden.
