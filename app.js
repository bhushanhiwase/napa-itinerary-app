(() => {
  const STORAGE_KEYS = {
    itinerary: 'napa_sat_itinerary_v1',
    prep: 'napa_sat_prep_v1'
  };

  const DATA = window.NAPA_DATA;
  const RES = DATA.reservation;

  let itinerary = loadJSON(STORAGE_KEYS.itinerary, DATA.defaultItinerary);
  let prepList = loadJSON(STORAGE_KEYS.prep, DATA.prepChecklist);
  let activeCategory = 'all';
  let activeArea = 'all';
  let searchQuery = '';
  let selectedPlaceId = null;
  const geocodeCache = new Map([
    [DATA.homeOrigin.address.toLowerCase(), { lat: DATA.homeOrigin.lat, lng: DATA.homeOrigin.lng }],
    [RES.address.toLowerCase(), { lat: RES.lat, lng: RES.lng }],
    ['1357 main st, st. helena, ca 94574', { lat: 38.5048022, lng: -122.4699323 }]
  ]);
  let liveRouteState = {
    status: 'loading',
    miles: 109.5,
    baseMinutes: 134,
    fetchedAt: null,
    targetKey: ''
  };

  // DOM refs
  const countdownEl = document.getElementById('trip-countdown');
  const btnInstallPwa = document.getElementById('btn-install-pwa');
  const weatherStripEl = document.getElementById('weather-strip');
  const liveRouteBadgeEl = document.getElementById('live-route-badge');
  const idealLeaveTimeEl = document.getElementById('ideal-leave-time');
  const idealLeaveDetailEl = document.getElementById('ideal-leave-detail');
  const originAddressInput = document.getElementById('origin-address');
  const btnUseGps = document.getElementById('btn-use-gps');
  const targetModeSelect = document.getElementById('target-mode');
  const bufferModeSelect = document.getElementById('buffer-mode');
  const btnRefreshRoute = document.getElementById('btn-refresh-route');
  const btnSyncDeparture = document.getElementById('btn-sync-departure');
  const btnGmapsFromHome = document.getElementById('btn-gmaps-from-home');
  const routeOptionsGridEl = document.getElementById('route-options-grid');
  const actualLeaveTimeInput = document.getElementById('actual-leave-time');
  const btnLeaveNow = document.getElementById('btn-leave-now');
  const btnAdaptPlan = document.getElementById('btn-adapt-plan');
  const adaptiveSummaryEl = document.getElementById('adaptive-summary');
  const adaptiveSuggestionsEl = document.getElementById('adaptive-suggestions');
  const hotelBannerEl = document.getElementById('hotel-banner');
  const liveSearchTitleEl = document.getElementById('live-search-title');
  const liveSearchQueryInput = document.getElementById('live-search-query');
  const liveSearchTypeSelect = document.getElementById('live-search-type');
  const btnLiveSearch = document.getElementById('btn-live-search');
  const btnClearLive = document.getElementById('btn-clear-live');
  const livePlacesStatusEl = document.getElementById('live-places-status');
  const livePlacesResultsEl = document.getElementById('live-places-results');
  const prepDrawer = document.getElementById('prep-drawer');
  const btnTogglePrep = document.getElementById('btn-toggle-prep');
  const prepChecklistEl = document.getElementById('prep-checklist');
  const itineraryListEl = document.getElementById('itinerary-list');
  const itineraryAlertEl = document.getElementById('itinerary-alert');
  const placesGridEl = document.getElementById('places-grid');
  const corridorMapWrap = document.getElementById('corridor-map-wrap');
  const corridorMapEl = document.getElementById('corridor-map');
  const btnToggleMap = document.getElementById('btn-toggle-map');
  const searchInput = document.getElementById('search-input');
  const areaFilter = document.getElementById('area-filter');
  const chipBtns = document.querySelectorAll('.chip');
  const countAllEl = document.getElementById('count-all');

  // Modal refs
  const modalBackdrop = document.getElementById('modal-backdrop');
  const modalTitle = document.getElementById('modal-title');
  const stopForm = document.getElementById('stop-form');
  const stopPlaceIdInput = document.getElementById('stop-place-id');
  const stopTitleInput = document.getElementById('stop-title');
  const stopTimeInput = document.getElementById('stop-time');
  const stopCategoryInput = document.getElementById('stop-category');
  const stopAddressInput = document.getElementById('stop-address');
  const stopNotesInput = document.getElementById('stop-notes');
  const toastEl = document.getElementById('toast');

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return structuredClone(fallback);
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length ? parsed : structuredClone(fallback);
    } catch {
      return structuredClone(fallback);
    }
  }

  function saveJSON(key, val) {
    localStorage.setItem(key, JSON.stringify(val));
  }

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toastEl.classList.add('hidden'), 2600);
  }

  function formatTime12h(hhmm) {
    if (!hhmm || !hhmm.includes(':')) return hhmm || '';
    const [hStr, mStr] = hhmm.split(':');
    const h = Number(hStr);
    const suffix = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}:${mStr} ${suffix}`;
  }

  function timeToMinutes(hhmm) {
    if (!hhmm || !hhmm.includes(':')) return 0;
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
  }

  function minutesToHHMM(totalMins) {
    const clamped = ((Math.round(totalMins) % 1440) + 1440) % 1440;
    const h = String(Math.floor(clamped / 60)).padStart(2, '0');
    const m = String(clamped % 60).padStart(2, '0');
    return `${h}:${m}`;
  }

  function formatDuration(mins) {
    const m = Math.round(mins);
    const h = Math.floor(m / 60);
    const rem = m % 60;
    return h > 0 ? `${h}h ${rem}m` : `${rem}m`;
  }

  function getDepartureTarget() {
    if (targetModeSelect.value === 'castello-direct') {
      return {
        title: 'Castello Check-In',
        time: RES.arriveByTime,
        address: RES.address,
        placeId: null,
        lat: RES.lat,
        lng: RES.lng
      };
    }
    const sorted = [...itinerary]
      .filter(s => s.id !== 'departure-home')
      .sort((a, b) => timeToMinutes(a.time) - timeToMinutes(b.time));
    const first = sorted[0];
    if (!first) {
      return {
        title: 'Castello Check-In',
        time: RES.arriveByTime,
        address: RES.address,
        placeId: null,
        lat: RES.lat,
        lng: RES.lng
      };
    }
    const place = first.placeId ? DATA.places.find(p => p.id === first.placeId) : null;
    const areaCenter = place ? DATA.areaCenters[place.area] : null;
    return {
      title: first.title,
      time: first.time,
      address: first.address || RES.address,
      placeId: first.placeId,
      lat: first.id === 'castello-anchor' || first.id === 'stop-3' ? RES.lat : (areaCenter ? areaCenter.lat : RES.lat),
      lng: first.id === 'castello-anchor' || first.id === 'stop-3' ? RES.lng : (areaCenter ? areaCenter.lng : RES.lng)
    };
  }

  async function geocodeAddress(address) {
    const key = address.trim().toLowerCase();
    if (geocodeCache.has(key)) return geocodeCache.get(key);
    try {
      const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(address)}&format=json&limit=1`;
      const res = await fetch(url);
      if (!res.ok) return null;
      const data = await res.json();
      if (Array.isArray(data) && data.length) {
        const coords = { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) };
        geocodeCache.set(key, coords);
        return coords;
      }
    } catch {
      return null;
    }
    return null;
  }

  async function refreshLiveRoute(forceGeocode = false) {
    const originAddr = originAddressInput.value.trim() || DATA.homeOrigin.address;
    const target = getDepartureTarget();
    const targetKey = `${originAddr}|${target.address}`;
    if (!forceGeocode && liveRouteState.targetKey === targetKey && liveRouteState.status === 'live') {
      updateDepartureUI();
      return;
    }

    liveRouteBadgeEl.textContent = 'Querying live OSRM map route…';
    let oCoords = geocodeCache.get(originAddr.toLowerCase()) || await geocodeAddress(originAddr);
    if (!oCoords) oCoords = { lat: DATA.homeOrigin.lat, lng: DATA.homeOrigin.lng };

    let dCoords = geocodeCache.get(target.address.toLowerCase());
    if (!dCoords) {
      dCoords = await geocodeAddress(target.address) || { lat: target.lat, lng: target.lng };
    }

    try {
      const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${oCoords.lng},${oCoords.lat};${dCoords.lng},${dCoords.lat}?overview=false&alternatives=true`;
      const res = await fetch(osrmUrl);
      if (!res.ok) throw new Error('OSRM HTTP error');
      const data = await res.json();
      if (!data.routes || !data.routes.length) throw new Error('No OSRM route');
      const primary = data.routes[0];
      liveRouteState = {
        status: 'live',
        miles: Math.round((primary.distance / 1609.344) * 10) / 10,
        baseMinutes: Math.round(primary.duration / 60),
        fetchedAt: new Date(),
        targetKey
      };
    } catch {
      const fallbackScale = target.address.includes('St. Helena') ? 0.92 : 1;
      liveRouteState = {
        status: 'benchmark',
        miles: Math.round(115 * fallbackScale * 10) / 10,
        baseMinutes: Math.round(122 * fallbackScale),
        fetchedAt: new Date(),
        targetKey
      };
    }
    updateDepartureUI();
  }

  function computeDeparturePlan() {
    const target = getDepartureTarget();
    const targetMins = timeToMinutes(target.time);
    const scale = Math.min(1.15, Math.max(0.75, liveRouteState.baseMinutes / 134));
    const satMaxScaled = Math.round(160 * scale);
    const mode = bufferModeSelect.value;

    let driveMins = liveRouteState.baseMinutes;
    let bufferMins = 15;
    let modeLabel = '';

    if (mode === 'sat-safe') {
      driveMins = Math.max(liveRouteState.baseMinutes + 22, satMaxScaled);
      bufferMins = 15;
      modeLabel = `${formatDuration(driveMins)} Sat upper traffic + 15m buffer`;
    } else if (mode === 'moderate') {
      driveMins = liveRouteState.baseMinutes;
      bufferMins = 20;
      modeLabel = `${formatDuration(driveMins)} live route + 20m traffic buffer`;
    } else {
      driveMins = liveRouteState.baseMinutes;
      bufferMins = 10;
      modeLabel = `${formatDuration(driveMins)} live baseline + 10m parking`;
    }

    const leaveMins = targetMins - (driveMins + bufferMins);
    const leaveHHMM = minutesToHHMM(leaveMins);
    return { target, driveMins, bufferMins, leaveHHMM, modeLabel };
  }

  function updateDepartureUI() {
    const originAddr = originAddressInput.value.trim() || DATA.homeOrigin.address;
    const plan = computeDeparturePlan();
    const firstOption = targetModeSelect.querySelector('option[value="first-stop"]');
    const sorted = [...itinerary]
      .filter(s => s.id !== 'departure-home')
      .sort((a, b) => timeToMinutes(a.time) - timeToMinutes(b.time));
    if (sorted[0] && firstOption) {
      firstOption.textContent = `First Stop: ${sorted[0].title.slice(0, 26)} (${formatTime12h(sorted[0].time)})`;
    }

    const timeLabel = liveRouteState.status === 'live'
      ? `Live OSRM Route: ${liveRouteState.miles} mi • ${formatDuration(liveRouteState.baseMinutes)} baseline`
      : `Google Maps Benchmark: ${liveRouteState.miles} mi • ${formatDuration(liveRouteState.baseMinutes)}`;
    liveRouteBadgeEl.textContent = timeLabel;

    idealLeaveTimeEl.textContent = formatTime12h(plan.leaveHHMM);
    idealLeaveDetailEl.textContent = `To reach ${plan.target.title} by ${formatTime12h(plan.target.time)} (${plan.modeLabel})`;

    btnGmapsFromHome.href = `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(originAddr)}&destination=${encodeURIComponent(plan.target.address)}&travelmode=driving`;

    routeOptionsGridEl.innerHTML = DATA.googleMapsRoutes.map((r, idx) => `
      <div class="route-pill ${idx === 0 ? 'recommended' : ''}">
        <div class="route-pill-head">
          <strong>${r.name}</strong>
          <span class="route-badge">${r.badge}</span>
        </div>
        <div class="route-stats">${r.distanceMiles} mi • Live: ${formatDuration(r.liveMinutes)} • Sat AM: ${formatDuration(r.satMinMinutes)}–${formatDuration(r.satMaxMinutes)}</div>
        <div class="route-note">${r.note}</div>
      </div>
    `).join('');
  }

  function mapsSearchUrl(query) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  }

  function mapsDirectionsFromCastle(destAddress) {
    return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(RES.address)}&destination=${encodeURIComponent(destAddress)}`;
  }

  function renderCountdown() {
    const target = new Date('2026-11-28T12:40:00-08:00');
    const now = new Date();
    const diffMs = target - now;
    if (diffMs <= 0) {
      const endTarget = new Date('2026-11-28T14:40:00-08:00');
      countdownEl.textContent = now <= endTarget
        ? '🍷 Tour in progress now!'
        : '✨ Trip day: Nov 28, 2026';
      return;
    }
    const totalHours = Math.floor(diffMs / (1000 * 60 * 60));
    const days = Math.floor(totalHours / 24);
    const hours = totalHours % 24;
    countdownEl.textContent = days > 0
      ? `⏳ ${days}d ${hours}h until Castello tasting`
      : `⏳ ${hours}h until Castello tasting`;
  }

  function renderPrepChecklist() {
    prepChecklistEl.innerHTML = '';
    prepList.forEach(item => {
      const li = document.createElement('li');
      const label = document.createElement('label');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !!item.done;
      cb.addEventListener('change', () => {
        item.done = cb.checked;
        saveJSON(STORAGE_KEYS.prep, prepList);
      });
      const span = document.createElement('span');
      span.textContent = item.label;
      label.append(cb, span);
      li.appendChild(label);
      prepChecklistEl.appendChild(li);
    });
  }

  function checkTimingConflicts() {
    const sorted = [...itinerary].sort((a, b) => timeToMinutes(a.time) - timeToMinutes(b.time));
    const warnings = [];
    const anchorStart = timeToMinutes('12:40');
    const anchorEnd = timeToMinutes('14:40');
    const arriveBy = timeToMinutes('12:25');

    sorted.forEach(stop => {
      if (stop.locked) return;
      const mins = timeToMinutes(stop.time);
      if (mins > arriveBy && mins < anchorEnd && stop.id !== 'stop-3') {
        warnings.push(`"${stop.title}" (${formatTime12h(stop.time)}) overlaps your 12:25 PM – 2:40 PM Castello window.`);
      } else if (mins >= anchorEnd && mins < anchorEnd + 15) {
        warnings.push(`"${stop.title}" (${formatTime12h(stop.time)}) starts right as your tour ends at 2:40 PM — allow 10–15 min for parking exit & driving.`);
      } else if (mins > arriveBy - 20 && mins <= arriveBy && stop.category !== 'logistics') {
        warnings.push(`"${stop.title}" (${formatTime12h(stop.time)}) is close to your 12:25 PM Castello check-in.`);
      }
    });

    if (warnings.length) {
      itineraryAlertEl.innerHTML = `<strong>Schedule Check:</strong> ${warnings[0]}`;
      itineraryAlertEl.classList.remove('hidden');
    } else {
      itineraryAlertEl.classList.add('hidden');
    }
  }

  function sortItinerary() {
    itinerary.sort((a, b) => timeToMinutes(a.time) - timeToMinutes(b.time));
  }

  function renderItinerary() {
    sortItinerary();
    saveJSON(STORAGE_KEYS.itinerary, itinerary);
    checkTimingConflicts();
    updateDepartureUI();
    itineraryListEl.innerHTML = '';

    itinerary.forEach((stop, idx) => {
      const li = document.createElement('li');
      li.className = `stop-card${stop.locked ? ' is-anchor' : ''}${stop.done ? ' is-done' : ''}`;

      const top = document.createElement('div');
      top.className = 'stop-top';

      const timeCol = document.createElement('div');
      timeCol.className = 'stop-time-col';

      const timeInput = document.createElement('input');
      timeInput.type = 'time';
      timeInput.className = 'time-input';
      timeInput.value = stop.time;
      timeInput.disabled = !!stop.locked;
      timeInput.title = stop.locked ? 'Confirmed reservation time' : 'Edit stop time';
      timeInput.addEventListener('change', () => {
        stop.time = timeInput.value || stop.time;
        renderItinerary();
        showToast(`Updated time for ${stop.title}`);
      });

      const catTag = document.createElement('span');
      catTag.className = `cat-tag cat-${stop.category}`;
      catTag.textContent = stop.locked
        ? 'Confirmed Anchor'
        : ({
            restaurant: 'Dining',
            winery: 'Winery',
            activity: 'Sight / Spa',
            hotel: 'Hotel Stay',
            logistics: 'Check-In'
          }[stop.category] || 'Stop');

      timeCol.append(timeInput, catTag);

      const controls = document.createElement('div');
      controls.className = 'stop-controls';

      const doneBtn = document.createElement('button');
      doneBtn.type = 'button';
      doneBtn.className = 'btn-icon';
      doneBtn.title = stop.done ? 'Mark not done' : 'Mark visited';
      doneBtn.textContent = stop.done ? '↩️' : '✅';
      doneBtn.addEventListener('click', () => {
        stop.done = !stop.done;
        renderItinerary();
      });
      controls.appendChild(doneBtn);

      if (!stop.locked) {
        if (idx > 0) {
          const upBtn = document.createElement('button');
          upBtn.type = 'button';
          upBtn.className = 'btn-icon';
          upBtn.title = 'Move earlier (swap order)';
          upBtn.textContent = '↑';
          upBtn.addEventListener('click', () => {
            const prev = itinerary[idx - 1];
            const tmp = stop.time;
            stop.time = prev.time;
            prev.time = tmp;
            renderItinerary();
          });
          controls.appendChild(upBtn);
        }

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn-icon';
        delBtn.title = 'Remove stop';
        delBtn.textContent = '🗑️';
        delBtn.addEventListener('click', () => {
          itinerary = itinerary.filter(s => s.id !== stop.id);
          renderItinerary();
          showToast(`Removed "${stop.title}"`);
        });
        controls.appendChild(delBtn);
      }

      top.append(timeCol, controls);

      const title = document.createElement('div');
      title.className = 'stop-title';
      title.textContent = stop.locked
        ? `${stop.title} (12:40 PM – 2:40 PM)`
        : `${formatTime12h(stop.time)} — ${stop.title}`;

      const addr = document.createElement('p');
      addr.className = 'stop-address';
      addr.textContent = stop.address ? `📍 ${stop.address}` : '📍 Napa Valley';

      const notes = document.createElement('textarea');
      notes.className = 'stop-notes';
      notes.rows = 2;
      notes.placeholder = 'Add personal notes...';
      notes.value = stop.notes || '';
      notes.addEventListener('change', () => {
        stop.notes = notes.value;
        saveJSON(STORAGE_KEYS.itinerary, itinerary);
      });

      const footer = document.createElement('div');
      footer.className = 'stop-footer';
      const link = document.createElement('a');
      link.href = stop.address
        ? (stop.locked ? mapsSearchUrl(`${stop.title} ${stop.address}`) : mapsDirectionsFromCastle(stop.address))
        : mapsSearchUrl(stop.title + ' Napa Valley CA');
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = stop.locked ? 'View Castle on Map ↗' : 'Directions from Castello ↗';

      const rightNote = document.createElement('span');
      rightNote.style.color = '#8a7f76';
      rightNote.textContent = stop.locked ? 'Locked reservation' : 'Auto-saved';

      footer.append(link, rightNote);
      li.append(top, title, addr, notes, footer);
      itineraryListEl.appendChild(li);
    });
  }

  function getFilteredPlaces() {
    const q = searchQuery.trim().toLowerCase();
    return DATA.places.filter(p => {
      if (activeCategory !== 'all' && p.category !== activeCategory) return false;
      if (activeArea !== 'all' && p.area !== activeArea) return false;
      if (!q) return true;
      const hay = `${p.name} ${p.subCategory} ${p.area} ${p.description} ${p.tip} ${p.bestTiming}`.toLowerCase();
      return hay.includes(q);
    });
  }

  function renderMap() {
    const places = getFilteredPlaces();
    const visibleIds = new Set(places.map(p => p.id));

    const pinsSvg = DATA.places.map(p => {
      const visible = visibleIds.has(p.id);
      const color = p.category === 'restaurant'
        ? '#c2591b'
        : p.category === 'winery'
          ? '#6e2234'
          : p.category === 'hotel'
            ? '#2563eb'
            : '#38614c';
      const isSelected = selectedPlaceId === p.id;
      return `
        <g class="map-pin ${isSelected ? 'selected' : ''}" data-id="${p.id}" style="opacity: ${visible ? 1 : 0.2}">
          <circle class="pin-ring" cx="${p.mapPos.x}" cy="${p.mapPos.y}" r="${isSelected ? 8.5 : 6.5}" fill="${color}" stroke="#ffffff" stroke-width="1.5" />
          <title>${p.name} (${p.area} • ${p.driveMinutes} min from Castello)</title>
        </g>
      `;
    }).join('');

    const selectedPlace = DATA.places.find(p => p.id === selectedPlaceId);
    const labelSvg = selectedPlace ? `
      <g transform="translate(${Math.min(Math.max(selectedPlace.mapPos.x, 82), 340)}, ${Math.max(selectedPlace.mapPos.y - 16, 22)})">
        <rect x="-78" y="-14" width="156" height="22" rx="6" fill="#221d1a" opacity="0.92"></rect>
        <text x="0" y="1" text-anchor="middle" fill="#fff" font-size="9.5" font-weight="600" font-family="Inter, sans-serif">
          ${selectedPlace.name.slice(0, 24)} (${selectedPlace.driveMinutes}m)
        </text>
      </g>
    ` : '';

    corridorMapEl.innerHTML = `
      <svg viewBox="0 0 460 260" xmlns="http://www.w3.org/2000/svg">
        <!-- Valley hills backdrop -->
        <path d="M0,45 Q90,15 190,42 T460,30 L460,0 L0,0 Z" fill="#e5dec9" />
        <path d="M0,260 L0,220 Q150,248 310,210 T460,235 L460,260 Z" fill="#e5dec9" />

        <!-- Town labels -->
        <text x="24" y="28" fill="#655b53" font-size="11" font-weight="700" font-family="Inter, sans-serif">CALISTOGA (NORTH)</text>
        <text x="260" y="248" fill="#655b53" font-size="10" font-weight="700" font-family="Inter, sans-serif">ST. HELENA</text>
        <text x="352" y="252" fill="#1e40af" font-size="9.5" font-weight="700" font-family="Inter, sans-serif">DOWNTOWN NAPA</text>

        <!-- Highway 29 -->
        <path d="M 35 72 C 135 98, 220 135, 420 232" fill="none" stroke="#c8beab" stroke-width="6" stroke-linecap="round" />
        <path d="M 35 72 C 135 98, 220 135, 420 232" fill="none" stroke="#ffffff" stroke-width="1.5" stroke-dasharray="6 5" />
        <text x="275" y="148" fill="#7a6f64" font-size="9.5" font-weight="600" transform="rotate(24 275 148)">Hwy 29 (St. Helena Hwy)</text>

        <!-- Silverado Trail -->
        <path d="M 85 38 C 205 62, 295 102, 445 186" fill="none" stroke="#dbd2c2" stroke-width="3.5" stroke-linecap="round" />
        <text x="315" y="106" fill="#8b8075" font-size="8.5" transform="rotate(24 315 106)">Silverado Trail</text>

        <!-- Place Pins -->
        ${pinsSvg}

        <!-- Castello di Amorosa Anchor Pin -->
        <g transform="translate(226, 146)">
          <circle cx="0" cy="0" r="13" fill="rgba(212, 175, 55, 0.28)" />
          <circle cx="0" cy="0" r="8.5" fill="#d4af37" stroke="#3c2606" stroke-width="2" />
          <text x="0" y="3.5" text-anchor="middle" font-size="10">🏰</text>
          <rect x="-52" y="13" width="104" height="17" rx="5" fill="#4f1624" />
          <text x="0" y="24.5" text-anchor="middle" fill="#fff" font-size="9" font-weight="700">Castello (12:40 PM)</text>
        </g>

        ${labelSvg}
      </svg>
    `;

    corridorMapEl.querySelectorAll('.map-pin').forEach(pin => {
      pin.addEventListener('click', () => {
        selectedPlaceId = pin.dataset.id;
        renderMap();
        renderPlaces();
        const card = placesGridEl.querySelector(`[data-place-id="${selectedPlaceId}"]`);
        if (card) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    });
  }

  function renderPlaces() {
    countAllEl.textContent = DATA.places.length;
    if (hotelBannerEl) {
      hotelBannerEl.classList.toggle('hidden', activeCategory !== 'hotel');
    }
    const places = getFilteredPlaces();
    placesGridEl.innerHTML = '';

    if (!places.length) {
      placesGridEl.innerHTML = `<p style="color: var(--ink-muted); font-size: 0.9rem;">No matching places found. Try switching Area to "All Areas" or clearing search.</p>`;
      return;
    }

    places.forEach(p => {
      const card = document.createElement('article');
      card.className = `place-card${selectedPlaceId === p.id ? ' highlighted' : ''}`;
      card.dataset.placeId = p.id;

      const inItinerary = itinerary.some(s => s.placeId === p.id);
      const isHotel = p.category === 'hotel';
      const hotelBookingUrl = `https://www.google.com/travel/hotels?q=${encodeURIComponent(p.name + ' Napa CA')}&dates=2026-11-28,2026-11-29&adults=2`;

      card.innerHTML = `
        <div>
          <div class="place-top">
            <span class="cat-tag cat-${p.category}">${p.area} • ${p.price}</span>
            <span class="place-drive">${isHotel ? '<span class="rate-pill">Under $400</span>' : `🚗 ${p.driveMinutes} min (${p.distanceMiles} mi)`}</span>
          </div>
          <h3>${p.name}</h3>
          <p class="place-sub">${p.subCategory} • ${isHotel ? `${p.driveMinutes} min from Castle` : `Best for: ${p.bestTiming}`}</p>
          <p class="place-desc">${p.description}</p>
          <div class="place-tip">
            <strong>Tip:</strong> ${p.tip}<br />
            <span>📍 ${p.address}</span>
          </div>
        </div>
        <div class="place-actions">
          <button class="btn btn-primary btn-sm add-place-btn" type="button">
            ${inItinerary ? '+ Add Again' : (isHotel ? '+ Add Stay' : '+ Add to Plan')}
          </button>
          ${isHotel
            ? `<a class="btn btn-gold btn-sm" href="${hotelBookingUrl}" target="_blank" rel="noopener noreferrer">Check Rates ↗</a>`
            : `<a class="btn btn-secondary btn-sm" href="${mapsDirectionsFromCastle(p.address)}" target="_blank" rel="noopener noreferrer">Route ↗</a>`
          }
        </div>
      `;

      card.querySelector('.add-place-btn').addEventListener('click', () => openModalForPlace(p));
      card.addEventListener('mouseenter', () => {
        if (selectedPlaceId !== p.id) {
          selectedPlaceId = p.id;
          renderMap();
        }
      });

      placesGridEl.appendChild(card);
    });
  }

  function openModalForPlace(place) {
    modalTitle.textContent = place ? `Add "${place.name}"` : 'Add Custom Stop';
    stopPlaceIdInput.value = place ? place.id : '';
    stopTitleInput.value = place ? place.name : '';
    stopTimeInput.value = place ? place.suggestedTime : '15:30';
    stopCategoryInput.value = place ? place.category : 'restaurant';
    stopAddressInput.value = place ? place.address : '';
    stopNotesInput.value = place ? `${place.tip}` : '';
    modalBackdrop.classList.remove('hidden');
    stopTimeInput.focus();
  }

  function closeModal() {
    modalBackdrop.classList.add('hidden');
    stopForm.reset();
  }

  // Event listeners
  btnTogglePrep.addEventListener('click', () => {
    const isHidden = prepDrawer.classList.toggle('hidden');
    btnTogglePrep.setAttribute('aria-expanded', String(!isHidden));
    btnTogglePrep.textContent = isHidden ? 'Visit Prep & Rules' : 'Hide Prep & Rules';
  });

  btnToggleMap.addEventListener('click', () => {
    const isHidden = corridorMapWrap.classList.toggle('hidden');
    btnToggleMap.setAttribute('aria-pressed', String(!isHidden));
    btnToggleMap.textContent = isHidden ? 'Show Map' : 'Hide Map';
  });

  document.getElementById('btn-add-custom').addEventListener('click', () => openModalForPlace(null));
  document.getElementById('modal-close').addEventListener('click', closeModal);
  document.getElementById('modal-cancel').addEventListener('click', closeModal);
  modalBackdrop.addEventListener('click', e => {
    if (e.target === modalBackdrop) closeModal();
  });

  stopForm.addEventListener('submit', e => {
    e.preventDefault();
    const newStop = {
      id: `stop-${Date.now()}`,
      time: stopTimeInput.value || '15:30',
      title: stopTitleInput.value.trim(),
      category: stopCategoryInput.value,
      address: stopAddressInput.value.trim(),
      notes: stopNotesInput.value.trim(),
      placeId: stopPlaceIdInput.value || null,
      locked: false,
      done: false
    };
    itinerary.push(newStop);
    renderItinerary();
    renderPlaces();
    closeModal();
    showToast(`Added "${newStop.title}" at ${formatTime12h(newStop.time)}`);
  });

  document.getElementById('btn-reset-plan').addEventListener('click', () => {
    itinerary = structuredClone(DATA.defaultItinerary);
    renderItinerary();
    renderPlaces();
    showToast('Reset to suggested Saturday plan');
  });

  document.getElementById('btn-export').addEventListener('click', async () => {
    sortItinerary();
    const lines = [
      `Napa Valley Saturday Itinerary (${RES.dateLabel})`,
      `Anchor: ${RES.winery} — ${RES.experience} (Order #${RES.orderNumber})`,
      '',
      ...itinerary.map(s => `- ${formatTime12h(s.time)} | ${s.title}${s.address ? ` (${s.address})` : ''}${s.notes ? `\n  Note: ${s.notes}` : ''}`)
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      showToast('Copied itinerary to clipboard!');
    } catch {
      showToast('Clipboard blocked — use Print to save PDF.');
    }
  });

  document.getElementById('btn-print').addEventListener('click', () => window.print());

  searchInput.addEventListener('input', () => {
    searchQuery = searchInput.value;
    renderMap();
    renderPlaces();
  });

  areaFilter.addEventListener('change', () => {
    activeArea = areaFilter.value;
    if (liveSearchTitleEl) {
      const scopeLabel = activeArea === 'all' ? 'Castello & Valley' : activeArea;
      liveSearchTitleEl.textContent = `🌐 Live Web Query Around ${scopeLabel} (OpenStreetMap)`;
    }
    renderMap();
    renderPlaces();
  });

  // Adaptive Actual Leave Time & Quick Breakfast Auto-Adjuster
  function getLiveDirectDriveToCastello() {
    const base = liveRouteState.baseMinutes || 128;
    const mode = bufferModeSelect.value;
    if (mode === 'sat-safe') return Math.max(base + 18, 138);
    if (mode === 'moderate') return base + 12;
    return base;
  }

  function runAdaptivePlanner(showFeedback = false) {
    if (!actualLeaveTimeInput || !adaptiveSummaryEl || !adaptiveSuggestionsEl) return;
    const actualHHMM = actualLeaveTimeInput.value;
    if (!actualHHMM) {
      showToast('Pick your actual leave time first.');
      return;
    }
    localStorage.setItem('napa_sat_actual_leave_v1', actualHHMM);

    const leaveMins = timeToMinutes(actualHHMM);
    const checkInMins = timeToMinutes(RES.arriveByTime); // 12:25 PM = 745
    const directDriveMins = getLiveDirectDriveToCastello();
    const directArriveMins = leaveMins + directDriveMins;
    const slackMins = checkInMins - directArriveMins;

    adaptiveSummaryEl.classList.remove('hidden', 'is-tight', 'is-late');

    if (slackMins < 0) {
      adaptiveSummaryEl.classList.add('is-late');
      adaptiveSummaryEl.innerHTML = `
        <div>
          <strong>⚠️ Tight Schedule:</strong> Leaving at <strong>${formatTime12h(actualHHMM)}</strong> (~${formatDuration(directDriveMins)} drive) puts direct arrival at <strong>${formatTime12h(minutesToHHMM(directArriveMins))}</strong> (${Math.abs(slackMins)} min after 12:25 PM check-in). Skip sit-down breakfast and head straight to Castello!
        </div>
        <button id="btn-auto-direct" class="btn btn-primary btn-sm" type="button">Auto-Clear Morning Stops</button>
      `;
      adaptiveSuggestionsEl.classList.add('hidden');
      adaptiveSuggestionsEl.innerHTML = '';
      document.getElementById('btn-auto-direct')?.addEventListener('click', () => autoAdjustItinerary(actualHHMM, null));
      if (showFeedback) showToast('Schedule is tight — recommend driving direct to Castello.');
      return;
    }

    if (slackMins < 15) {
      adaptiveSummaryEl.classList.add('is-tight');
      adaptiveSummaryEl.innerHTML = `
        <div>
          <strong>⏱️ Minimal Slack (${slackMins} min):</strong> Leaving at <strong>${formatTime12h(actualHHMM)}</strong> gets you to Castello at <strong>${formatTime12h(minutesToHHMM(directArriveMins))}</strong>. Only enough time for a super quick drive-thru coffee before 12:25 PM check-in.
        </div>
        <button id="btn-auto-direct" class="btn btn-primary btn-sm" type="button">Sync Direct Leave</button>
      `;
      adaptiveSuggestionsEl.classList.add('hidden');
      adaptiveSuggestionsEl.innerHTML = '';
      document.getElementById('btn-auto-direct')?.addEventListener('click', () => autoAdjustItinerary(actualHHMM, null));
      if (showFeedback) showToast(`Direct ETA ${formatTime12h(minutesToHHMM(directArriveMins))} — minimal slack.`);
      return;
    }

    const scale = directDriveMins / 128;
    const scored = (DATA.enRouteBreakfast || []).map(stop => {
      const driveToStop = Math.round(stop.minsFromSJ * scale);
      const driveAfterStop = Math.round(stop.minsToCastello * scale);
      const totalExtra = stop.stopDurationMins + stop.detourMins;
      const arriveStopMins = leaveMins + driveToStop;
      const departStopMins = arriveStopMins + stop.stopDurationMins;
      const arriveCastelloMins = departStopMins + driveAfterStop;
      const bufferLeft = checkInMins - arriveCastelloMins;
      return {
        ...stop,
        arriveStopMins,
        departStopMins,
        arriveCastelloMins,
        bufferLeft,
        fits: bufferLeft >= 0 && totalExtra <= slackMins + 8
      };
    });

    const fitting = scored.filter(s => s.fits).sort((a, b) => b.bufferLeft - a.bufferLeft);
    const displayStops = fitting.length ? fitting.slice(0, 4) : scored.sort((a, b) => b.bufferLeft - a.bufferLeft).slice(0, 2);

    adaptiveSummaryEl.innerHTML = `
      <div>
        <strong>✅ ${slackMins} min spare before 12:25 PM check-in!</strong> Leaving at <strong>${formatTime12h(actualHHMM)}</strong> (direct ETA <strong>${formatTime12h(minutesToHHMM(directArriveMins))}</strong>). Here are quick breakfast stops that fit your timing:
      </div>
      <button id="btn-auto-direct" class="btn btn-outline btn-sm" type="button">Just Sync ${formatTime12h(actualHHMM)} Departure</button>
    `;
    document.getElementById('btn-auto-direct')?.addEventListener('click', () => autoAdjustItinerary(actualHHMM, null));

    adaptiveSuggestionsEl.classList.remove('hidden');
    adaptiveSuggestionsEl.innerHTML = '';

    displayStops.forEach((s, idx) => {
      const card = document.createElement('div');
      card.className = `bk-card${idx === 0 ? ' is-best' : ''}`;
      card.innerHTML = `
        <div>
          <div class="bk-meta">${idx === 0 ? '⭐ Best Fit • ' : ''}${s.area} • ${s.price} • ~${s.stopDurationMins}m stop</div>
          <h4>${s.name}</h4>
          <p class="bk-vibe">${s.vibe}</p>
        </div>
        <div>
          <div class="bk-timing">
            Arrive ${formatTime12h(minutesToHHMM(s.arriveStopMins))} → Reach Castle ${formatTime12h(minutesToHHMM(s.arriveCastelloMins))} (${s.bufferLeft >= 0 ? `${s.bufferLeft}m early` : `${Math.abs(s.bufferLeft)}m tight`})
          </div>
          <div class="bk-actions" style="margin-top:8px;">
            <button class="btn btn-primary btn-sm btn-pick-bk" type="button">+ Add &amp; Adjust Plan</button>
            <a class="btn btn-secondary btn-sm" href="${mapsSearchUrl(`${s.name} ${s.address}`)}" target="_blank" rel="noopener noreferrer">Map ↗</a>
          </div>
        </div>
      `;
      card.querySelector('.btn-pick-bk').addEventListener('click', () => autoAdjustItinerary(actualHHMM, s));
      adaptiveSuggestionsEl.appendChild(card);
    });

    if (showFeedback) showToast(`Found ${displayStops.length} breakfast stops for a ${formatTime12h(actualHHMM)} departure!`);
  }

  function autoAdjustItinerary(actualHHMM, breakfastStop) {
    const originAddr = originAddressInput.value.trim() || DATA.homeOrigin.address;
    const checkInMins = timeToMinutes(RES.arriveByTime);
    const leaveMins = timeToMinutes(actualHHMM);

    // Keep confirmed anchor, 12:25 check-in, and all post-castello stops; clear conflicting pre-castle optional stops
    itinerary = itinerary.filter(s => {
      if (s.locked || s.id === 'stop-3') return true;
      if (s.id === 'departure-home' || s.id === 'adaptive-breakfast') return false;
      const m = timeToMinutes(s.time);
      if (m < checkInMins) {
        // Keep only if user has plenty of time and didn't replace with a new breakfast stop
        return !breakfastStop && m >= leaveMins + 95;
      }
      return true;
    });

    itinerary.push({
      id: 'departure-home',
      time: actualHHMM,
      title: `Depart Home (Actual Leave Time)`,
      category: 'logistics',
      address: originAddr,
      notes: breakfastStop
        ? `Auto-adjusted for ${breakfastStop.name} en route before 12:25 PM Castello check-in.`
        : `Auto-adjusted direct drive to Castello di Amorosa check-in (12:25 PM).`,
      placeId: null,
      locked: false,
      done: false
    });

    if (breakfastStop) {
      itinerary.push({
        id: 'adaptive-breakfast',
        time: minutesToHHMM(breakfastStop.arriveStopMins),
        title: `Quick Breakfast: ${breakfastStop.name}`,
        category: 'restaurant',
        address: breakfastStop.address,
        notes: `${breakfastStop.vibe} (~${breakfastStop.stopDurationMins} min stop → arrive at Castello ~${formatTime12h(minutesToHHMM(breakfastStop.arriveCastelloMins))}).`,
        placeId: null,
        locked: false,
        done: false
      });
    }

    renderItinerary();
    renderPlaces();
    showToast(breakfastStop
      ? `Adjusted itinerary for ${formatTime12h(actualHHMM)} leave + ${breakfastStop.name}!`
      : `Adjusted itinerary for ${formatTime12h(actualHHMM)} direct departure!`
    );
  }

  if (btnLeaveNow && actualLeaveTimeInput) {
    btnLeaveNow.addEventListener('click', () => {
      const now = new Date();
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      actualLeaveTimeInput.value = `${hh}:${mm}`;
      runAdaptivePlanner(true);
    });
  }
  if (btnAdaptPlan) {
    btnAdaptPlan.addEventListener('click', () => runAdaptivePlanner(true));
  }
  if (actualLeaveTimeInput) {
    const savedLeave = localStorage.getItem('napa_sat_actual_leave_v1');
    if (savedLeave) actualLeaveTimeInput.value = savedLeave;
    actualLeaveTimeInput.addEventListener('change', () => runAdaptivePlanner(false));
  }

  chipBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      chipBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      activeCategory = btn.dataset.category;
      renderMap();
      renderPlaces();
    });
  });

  btnRefreshRoute.addEventListener('click', () => {
    refreshLiveRoute(true);
    showToast('Refreshing live map route from San Jose…');
  });

  targetModeSelect.addEventListener('change', () => refreshLiveRoute(false));
  bufferModeSelect.addEventListener('change', () => {
    updateDepartureUI();
    runAdaptivePlanner(false);
  });

  btnSyncDeparture.addEventListener('click', () => {
    const originAddr = originAddressInput.value.trim() || DATA.homeOrigin.address;
    const plan = computeDeparturePlan();
    const existing = itinerary.find(s => s.id === 'departure-home');
    const stopData = {
      id: 'departure-home',
      time: plan.leaveHHMM,
      title: 'Depart San Jose (Drive to Napa Valley)',
      category: 'logistics',
      address: originAddr,
      notes: `Target: ${plan.target.title} by ${formatTime12h(plan.target.time)} (${plan.modeLabel}). Recommended corridor: I-680 N → CA-29 N.`,
      placeId: null,
      locked: false,
      done: false
    };
    if (existing) {
      Object.assign(existing, stopData);
    } else {
      itinerary.push(stopData);
    }
    renderItinerary();
    showToast(`Synced ${formatTime12h(plan.leaveHHMM)} departure to itinerary`);
  });

  // 1. Live Napa Weather (Open-Meteo)
  function weatherLabel(code) {
    if (code === 0) return '☀️ Clear';
    if (code <= 2) return '⛅ Partly Cloudy';
    if (code === 3) return '☁️ Overcast';
    if (code === 45 || code === 48) return '🌫️ Morning Fog';
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return '🌧️ Rain Chance';
    return '🌤️ Mild';
  }

  async function fetchNapaWeather() {
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${RES.lat}&longitude=${RES.lng}&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_probability_max&hourly=temperature_2m,precipitation_probability,weathercode&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=America%2FLos_Angeles&start_date=${RES.dateISO}&end_date=${RES.dateISO}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error('Weather fetch failed');
      const w = await res.json();
      const hi = Math.round(w.daily.temperature_2m_max[0]);
      const lo = Math.round(w.daily.temperature_2m_min[0]);
      const rainMax = w.daily.precipitation_probability_max[0];
      const cond = weatherLabel(w.daily.weathercode[0]);

      const pickHour = (hr) => {
        const idx = w.hourly.time.findIndex(t => t.endsWith(`T${String(hr).padStart(2, '0')}:00`));
        return idx >= 0 ? `${Math.round(w.hourly.temperature_2m[idx])}°F` : '--';
      };

      const tip = rainMax >= 30
        ? 'Pack a rain jacket for the drawbridge & courtyard.'
        : 'Comfortable outdoor temps; bring a light jacket for cool underground cellars.';

      weatherStripEl.innerHTML = `
        <div class="weather-main">
          <strong>Sat Nov 28 Napa Weather:</strong>
          <span>${cond} • High ${hi}°F / Low ${lo}°F • ${rainMax}% rain</span>
        </div>
        <div class="weather-hours">
          <span>10 AM: ${pickHour(10)}</span>
          <span>12 PM (Check-in): ${pickHour(12)}</span>
          <span>3 PM: ${pickHour(15)}</span>
          <span>6 PM: ${pickHour(18)}</span>
        </div>
        <div class="weather-tip">🧥 ${tip}</div>
      `;
    } catch {
      weatherStripEl.textContent = 'Sat Nov 28 Weather unavailable offline — dress in layers for cool castle cellars.';
    }
  }

  // 2. Phone GPS Start Location
  btnUseGps.addEventListener('click', () => {
    if (!navigator.geolocation) {
      showToast('GPS geolocation is not supported in this browser.');
      return;
    }
    btnUseGps.disabled = true;
    btnUseGps.textContent = 'Locating…';
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        let label = `Current GPS (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
        try {
          const revRes = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json`);
          if (revRes.ok) {
            const rev = await revRes.json();
            if (rev.display_name) {
              label = rev.display_name.split(',').slice(0, 3).join(',').trim();
            }
          }
        } catch {
          // Keep raw GPS coordinate label
        }
        originAddressInput.value = label;
        geocodeCache.set(label.toLowerCase(), { lat, lng });
        btnUseGps.disabled = false;
        btnUseGps.textContent = '📍 GPS';
        await refreshLiveRoute(true);
        showToast('Updated start point from phone GPS');
      },
      (err) => {
        btnUseGps.disabled = false;
        btnUseGps.textContent = '📍 GPS';
        showToast(`GPS unavailable (${err.message})`);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  });

  // 3. Live Nearby Web Search (Overpass API)
  function haversineMiles(lat1, lon1, lat2, lon2) {
    const toRad = d => (d * Math.PI) / 180;
    const R = 3958.8;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function getLiveSearchCenter() {
    if (activeArea !== 'all' && DATA.areaCenters[activeArea]) {
      return { ...DATA.areaCenters[activeArea], label: activeArea };
    }
    return { lat: RES.lat, lng: RES.lng, label: 'Castello di Amorosa' };
  }

  function buildOverpassQuery(type) {
    const center = getLiveSearchCenter();
    const c = `${center.lat},${center.lng}`;
    const radius = activeArea === 'Downtown Napa' ? 4500 : 8000;
    if (type === 'restaurant') {
      return `[out:json][timeout:15];(node["amenity"~"restaurant|cafe|fast_food|bakery"](around:${radius},${c});way["amenity"~"restaurant|cafe"](around:${radius},${c}););out center 40;`;
    }
    if (type === 'hotel') {
      return `[out:json][timeout:15];(node["tourism"~"hotel|motel|guest_house|bed_and_breakfast"](around:${radius},${c});way["tourism"~"hotel|motel|guest_house"](around:${radius},${c}););out center 40;`;
    }
    if (type === 'winery') {
      return `[out:json][timeout:15];(node["craft"="winery"](around:${radius},${c});way["craft"="winery"](around:${radius},${c});node["shop"="wine"](around:${radius},${c}););out center 40;`;
    }
    if (type === 'sights') {
      return `[out:json][timeout:15];(node["tourism"~"attraction|viewpoint|museum|gallery"](around:${radius},${c});node["leisure"~"park|spa"](around:${radius},${c});way["leisure"="park"](around:${radius},${c}););out center 40;`;
    }
    return `[out:json][timeout:15];(node["amenity"~"restaurant|cafe"](around:${radius},${c});node["tourism"~"hotel|attraction|viewpoint"](around:${radius},${c});node["craft"="winery"](around:${radius},${c}););out center 50;`;
  }

  async function runLiveNearbySearch() {
    const keyword = liveSearchQueryInput.value.trim().toLowerCase();
    const type = liveSearchTypeSelect.value;
    btnLiveSearch.disabled = true;
    btnLiveSearch.textContent = 'Querying…';
    livePlacesStatusEl.classList.remove('hidden');
    livePlacesStatusEl.textContent = 'Querying live OpenStreetMap places around Castello di Amorosa…';

    try {
      const res = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: { 'Accept': 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: buildOverpassQuery(type) })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const seen = new Set();
      const items = [];

      for (const el of json.elements || []) {
        const tags = el.tags || {};
        if (!tags.name) continue;
        const nameKey = tags.name.toLowerCase();
        if (nameKey.includes('castello di amorosa') || seen.has(nameKey)) continue;

        const lat = el.lat ?? el.center?.lat;
        const lng = el.lon ?? el.center?.lon;
        if (lat == null || lng == null) continue;

        const hay = `${tags.name} ${tags.cuisine || ''} ${tags.amenity || ''} ${tags.craft || ''} ${tags.tourism || ''} ${tags['addr:city'] || ''}`.toLowerCase();
        if (keyword && !hay.includes(keyword)) continue;

        seen.add(nameKey);
        const distMi = haversineMiles(RES.lat, RES.lng, lat, lng);
        const street = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ');
        const city = tags['addr:city'] || 'Napa Valley';
        const fullAddr = [street, city, 'CA'].filter(Boolean).join(', ');
        const category = (tags.tourism === 'hotel' || tags.tourism === 'motel' || tags.tourism === 'guest_house' || tags.tourism === 'bed_and_breakfast')
          ? 'hotel'
          : (tags.craft === 'winery' || tags.shop === 'wine'
            ? 'winery'
            : (tags.tourism || tags.leisure ? 'activity' : 'restaurant'));

        items.push({
          id: `osm-${el.id}`,
          name: tags.name,
          category,
          subCategory: tags.cuisine ? tags.cuisine.replace(/;/g, ', ') : (tags.craft || tags.amenity || tags.tourism || 'Local Spot'),
          area: city,
          distanceMiles: Math.round(distMi * 10) / 10,
          driveMinutes: Math.max(2, Math.round(distMi * 2.1 + 1)),
          address: fullAddr,
          hours: tags.opening_hours || '',
          website: tags.website || tags['contact:website'] || '',
          phone: tags.phone || tags['contact:phone'] || '',
          suggestedTime: '15:30',
          tip: [tags.opening_hours ? `Hours: ${tags.opening_hours}` : null, tags.phone ? `Tel: ${tags.phone}` : null].filter(Boolean).join(' • ') || 'Live OpenStreetMap listing near Castello di Amorosa.'
        });
      }

      items.sort((a, b) => a.distanceMiles - b.distanceMiles);
      const top = items.slice(0, 12);

      livePlacesResultsEl.innerHTML = '';
      btnClearLive.classList.remove('hidden');

      if (!top.length) {
        livePlacesResultsEl.classList.add('hidden');
        livePlacesStatusEl.textContent = 'No live OpenStreetMap matches for that filter. Try clearing the keyword.';
      } else {
        livePlacesStatusEl.textContent = `Found ${items.length} live OSM places nearby (showing closest ${top.length}):`;
        livePlacesResultsEl.classList.remove('hidden');
        top.forEach(p => {
          const card = document.createElement('article');
          card.className = 'place-card is-live-result';
          card.innerHTML = `
            <div>
              <div class="place-top">
                <span class="cat-tag cat-${p.category}">LIVE OSM • ${p.area}</span>
                <span class="place-drive">~${p.driveMinutes} min (${p.distanceMiles} mi)</span>
              </div>
              <h3>${p.name}</h3>
              <p class="place-sub">${p.subCategory}</p>
              <div class="place-tip">
                ${p.hours ? `<strong>Hours:</strong> ${p.hours}<br/>` : ''}
                ${p.phone ? `<strong>Phone:</strong> ${p.phone}<br/>` : ''}
                <span>📍 ${p.address}</span>
                ${p.website ? `<br/><a href="${p.website}" target="_blank" rel="noopener noreferrer">Website ↗</a>` : ''}
              </div>
            </div>
            <div class="place-actions">
              <button class="btn btn-primary btn-sm add-live-btn" type="button">+ Add to Plan</button>
              <a class="btn btn-secondary btn-sm" href="${mapsDirectionsFromCastle(`${p.name} ${p.address}`)}" target="_blank" rel="noopener noreferrer">Route ↗</a>
            </div>
          `;
          card.querySelector('.add-live-btn').addEventListener('click', () => openModalForPlace(p));
          livePlacesResultsEl.appendChild(card);
        });
      }
    } catch {
      livePlacesStatusEl.textContent = 'Live OpenStreetMap query failed (check network connection or try again in a few seconds).';
    } finally {
      btnLiveSearch.disabled = false;
      btnLiveSearch.textContent = 'Query Live Web';
    }
  }

  btnLiveSearch.addEventListener('click', runLiveNearbySearch);
  liveSearchQueryInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runLiveNearbySearch();
    }
  });
  btnClearLive.addEventListener('click', () => {
    livePlacesResultsEl.innerHTML = '';
    livePlacesResultsEl.classList.add('hidden');
    livePlacesStatusEl.classList.add('hidden');
    btnClearLive.classList.add('hidden');
  });

  // 4. PWA Service Worker & Install Prompt
  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    btnInstallPwa.classList.remove('hidden');
  });

  btnInstallPwa.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    btnInstallPwa.classList.add('hidden');
  });

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // Init
  renderCountdown();
  renderPrepChecklist();
  renderItinerary();
  renderMap();
  renderPlaces();
  runAdaptivePlanner(false);
  refreshLiveRoute(false);
  fetchNapaWeather();
})();
