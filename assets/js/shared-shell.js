// Shared shell ES module: canonical 61-symbol SVG sprite and overlay injector.
// Single source of truth for #notifPopover, #modalRoot, #readerView, and #tasbihModalRoot.

const SVG_SPRITE_HTML = `<svg id="sharedSvgSprite" class="svg-sprite-hidden" aria-hidden="true">
<symbol id="ic-accessibility_new" viewBox="0 -960 960 960"><path d="M423.5-743.5Q400-767 400-800t23.5-56.5Q447-880 480-880t56.5 23.5Q560-833 560-800t-23.5 56.5Q513-720 480-720t-56.5-23.5ZM360-80v-520q-60-5-122-15t-118-25l20-80q78 21 166 30.5t174 9.5q86 0 174-9.5T820-720l20 80q-56 15-118 25t-122 15v520h-80v-240h-80v240h-80Z"/></symbol>
<symbol id="ic-auto_awesome" viewBox="0 -960 960 960"><path d="m760-600-50-110-110-50 110-50 50-110 50 110 110 50-110 50-50 110Zm0 560-50-110-110-50 110-50 50-110 50 110 110 50-110 50-50 110ZM360-160 260-380 40-480l220-100 100-220 100 220 220 100-220 100-100 220Zm0-194 40-86 86-40-86-40-40-86-40 86-86 40 86 40 40 86Zm0-126Z"/></symbol>
<symbol id="ic-calendar_month" viewBox="0 -960 960 960"><path d="M200-80q-33 0-56.5-23.5T120-160v-560q0-33 23.5-56.5T200-800h40v-80h80v80h320v-80h80v80h40q33 0 56.5 23.5T840-720v560q0 33-23.5 56.5T760-80H200Zm0-80h560v-400H200v400Zm0-480h560v-80H200v80Zm0 0v-80 80Zm280 240q-17 0-28.5-11.5T440-440q0-17 11.5-28.5T480-480q17 0 28.5 11.5T520-440q0 17-11.5 28.5T480-400Zm-188.5-11.5Q280-423 280-440t11.5-28.5Q303-480 320-480t28.5 11.5Q360-457 360-440t-11.5 28.5Q337-400 320-400t-28.5-11.5ZM640-400q-17 0-28.5-11.5T600-440q0-17 11.5-28.5T640-480q17 0 28.5 11.5T680-440q0 17-11.5 28.5T640-400ZM480-240q-17 0-28.5-11.5T440-280q0-17 11.5-28.5T480-320q17 0 28.5 11.5T520-280q0 17-11.5 28.5T480-240Zm-188.5-11.5Q280-263 280-280t11.5-28.5Q303-320 320-320t28.5 11.5Q360-297 360-280t-11.5 28.5Q337-240 320-240t-28.5-11.5ZM640-240q-17 0-28.5-11.5T600-280q0-17 11.5-28.5T640-320q17 0 28.5 11.5T680-280q0 17-11.5 28.5T640-240Z"/></symbol>
<symbol id="ic-check" viewBox="0 -960 960 960"><path d="M382-240 154-468l57-57 171 171 367-367 57 57-424 424Z"/></symbol>
<symbol id="ic-check_circle" viewBox="0 -960 960 960"><path d="m424-296 282-282-56-56-226 226-114-114-56 56 170 170Zm56 216q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z"/></symbol>
<symbol id="ic-check_circle-fill" viewBox="0 -960 960 960"><path d="m424-296 282-282-56-56-226 226-114-114-56 56 170 170Zm56 216q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Z"/></symbol>
<symbol id="ic-chevron_left" viewBox="0 -960 960 960"><path d="M560-240 320-480l240-240 56 56-184 184 184 184-56 56Z"/></symbol>
<symbol id="ic-chevron_right" viewBox="0 -960 960 960"><path d="M504-480 320-664l56-56 240 240-240 240-56-56 184-184Z"/></symbol>
<symbol id="ic-close" viewBox="0 -960 960 960"><path d="m256-200-56-56 224-224-224-224 56-56 224 224 224-224 56 56-224 224 224 224-56 56-224-224-224 224Z"/></symbol>
<symbol id="ic-cloud_off" viewBox="0 -960 960 960"><path d="M792-56 686-160H260q-92 0-156-64T40-380q0-77 47.5-137T210-594l-154-154 56-56 736 736-56 56ZM260-240h346L284-562q-71 10-117.5 62.5T120-380q0 58 41 99t99 41Zm588 30-58-58q24-19 37-47t13-61q0-50-35-85t-85-35h-60v-80q0-83-58.5-141.5T460-760q-44 0-84 18.5T308-690l-58-58q39-44 93-68t117-24q112 0 192.5 76T740-578q76 11 128 69.5T920-376q0 51-20.5 96T848-210Z"/></symbol>
<symbol id="ic-dark_mode" viewBox="0 -960 960 960"><path d="M480-120q-150 0-255-105T120-480q0-150 105-255t255-105q14 0 27.5 1t26.5 3q-41 29-65.5 75.5T444-660q0 90 63 153t153 63q55 0 101-24.5t75-65.5q2 13 3 26.5t1 27.5q0 150-105 255T480-120Zm0-80q88 0 158-48.5T740-375q-20 5-40 8t-40 3q-123 0-209.5-86.5T364-660q0-20 3-40t8-40q-78 32-126.5 102T200-480q0 116 82 198t198 82Zm-10-270Z"/></symbol>
<symbol id="ic-error" viewBox="0 -960 960 960"><path d="M480-280q17 0 28.5-11.5T520-320q0-17-11.5-28.5T480-360q-17 0-28.5 11.5T440-320q0 17 11.5 28.5T480-280Zm-40-160h80v-240h-80v240Zm40 360q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z"/></symbol>
<symbol id="ic-expand_more" viewBox="0 -960 960 960"><path d="M480-345 240-585l56-56 184 184 184-184 56 56-240 240Z"/></symbol>
<symbol id="ic-history" viewBox="0 -960 960 960"><path d="M480-120q-138 0-240.5-91.5T122-440h82q14 104 92.5 172T480-200q117 0 198.5-81.5T760-480q0-117-81.5-198.5T480-760q-69 0-129 32t-101 88h110v80H120v-240h80v94q51-64 124.5-99T480-840q75 0 140.5 28.5t114 77q48.5 48.5 77 114T840-480q0 75-28.5 140.5t-77 114q-48.5 48.5-114 77T480-120Zm112-192L440-464v-216h80v184l128 128-56 56Z"/></symbol>
<symbol id="ic-hourglass_top" viewBox="0 -960 960 960"><path d="M320-160h320v-120q0-66-47-113t-113-47q-66 0-113 47t-47 113v120ZM160-80v-80h80v-120q0-61 28.5-114.5T348-480q-51-32-79.5-85.5T240-680v-120h-80v-80h640v80h-80v120q0 61-28.5 114.5T612-480q51 32 79.5 85.5T720-280v120h80v80H160Z"/></symbol>
<symbol id="ic-keyboard_arrow_down" viewBox="0 -960 960 960"><path d="M480-344 240-584l56-56 184 184 184-184 56 56-240 240Z"/></symbol>
<symbol id="ic-keyboard_arrow_up" viewBox="0 -960 960 960"><path d="M480-528 296-344l-56-56 240-240 240 240-56 56-184-184Z"/></symbol>
<symbol id="ic-content_copy" viewBox="0 -960 960 960"><path d="M360-240q-33 0-56.5-23.5T280-320v-480q0-33 23.5-56.5T360-880h360q33 0 56.5 23.5T800-800v480q0 33-23.5 56.5T720-240H360Zm0-80h360v-480H360v480ZM200-80q-33 0-56.5-23.5T120-160v-560h80v560h440v80H200Zm160-240v-480 480Z"/></symbol>
<symbol id="ic-location_on" viewBox="0 -960 960 960"><path d="M480-480q33 0 56.5-23.5T560-560q0-33-23.5-56.5T480-640q-33 0-56.5 23.5T400-560q0 33 23.5 56.5T480-480Zm0 294q122-112 181-203.5T720-552q0-109-69.5-178.5T480-800q-101 0-170.5 69.5T240-552q0 71 59 162.5T480-186Zm0 106Q319-217 239.5-334.5T160-552q0-150 96.5-239T480-880q127 0 223.5 89T800-552q0 100-79.5 217.5T480-80Zm0-480Z"/></symbol>
<symbol id="ic-menu_book" viewBox="0 -960 960 960"><path d="M560-564v-68q33-14 67.5-21t72.5-7q26 0 51 4t49 10v64q-24-9-48.5-13.5T700-600q-38 0-73 9.5T560-564Zm0 220v-68q33-14 67.5-21t72.5-7q26 0 51 4t49 10v64q-24-9-48.5-13.5T700-380q-38 0-73 9t-67 27Zm0-110v-68q33-14 67.5-21t72.5-7q26 0 51 4t49 10v64q-24-9-48.5-13.5T700-490q-38 0-73 9.5T560-454ZM260-320q47 0 91.5 10.5T440-278v-394q-41-24-87-36t-93-12q-36 0-71.5 7T120-692v396q35-12 69.5-18t70.5-6Zm260 42q44-21 88.5-31.5T700-320q36 0 70.5 6t69.5 18v-396q-33-14-68.5-21t-71.5-7q-47 0-93 12t-87 36v394Zm-40 118q-48-38-104-59t-116-21q-42 0-82.5 11T100-198q-21 11-40.5-1T40-234v-482q0-11 5.5-21T62-752q46-24 96-36t102-12q58 0 113.5 15T480-740q51-30 106.5-45T700-800q52 0 102 12t96 36q11 5 16.5 15t5.5 21v482q0 23-19.5 35t-40.5 1q-37-20-77.5-31T700-240q-60 0-116 21t-104 59ZM280-494Z"/></symbol>
<symbol id="ic-menu_book-fill" viewBox="0 -960 960 960"><path d="M560-564v-68q33-14 67.5-21t72.5-7q26 0 51 4t49 10v64q-24-9-48.5-13.5T700-600q-38 0-73 9.5T560-564Zm0 220v-68q33-14 67.5-21t72.5-7q26 0 51 4t49 10v64q-24-9-48.5-13.5T700-380q-38 0-73 9t-67 27Zm0-110v-68q33-14 67.5-21t72.5-7q26 0 51 4t49 10v64q-24-9-48.5-13.5T700-490q-38 0-73 9.5T560-454Zm-40 176q44-21 88.5-31.5T700-320q36 0 70.5 6t69.5 18v-396q-33-14-68.5-21t-71.5-7q-47 0-93 12t-87 36v394Zm-40 118q-48-38-104-59t-116-21q-42 0-82.5 11T100-198q-21 11-40.5-1T40-234v-482q0-11 5.5-21T62-752q47-23 96.5-35.5T260-800q58 0 113.5 15T480-740q51-30 106.5-45T700-800q52 0 101.5 12.5T898-752q11 5 16.5 15t5.5 21v482q0 23-19.5 35t-40.5 1q-37-20-77.5-31T700-240q-60 0-116 21t-104 59Z"/></symbol>
<symbol id="ic-mosque" viewBox="0 -960 960 960"><path d="M40-120v-491q-18-11-29-28.5T0-680q0-23 24-56t56-64q32 31 56 64t24 56q0 23-11 40.5T120-611v171h80v-80q0-25 16-48t46-30q-11-17-16.5-37t-5.5-41q0-40 19-74t51-56l170-114 170 114q32 22 51 56t19 74q0 21-5.5 41T698-598q30 7 46 30t16 48v80h80v-171q-18-11-29-28.5T800-680q0-23 24-56t56-64q32 31 56 64t24 56q0 23-11 40.5T920-611v491H520v-160q0-17-11.5-28.5T480-320q-17 0-28.5 11.5T440-280v160H40Zm356-480h168q32 0 54-22t22-54q0-20-9-36.5T606-740l-126-84-126 84q-16 11-25 27.5t-9 36.5q0 32 22 54t54 22ZM120-200h240v-80q0-50 35-85t85-35q50 0 85 35t35 85v80h240v-160H680v-160H280v160H120v160Zm360-320Zm0-80Zm0 2Z"/></symbol>
<symbol id="ic-my_location" viewBox="0 -960 960 960"><path d="M440-42v-80q-125-14-214.5-103.5T122-440H42v-80h80q14-125 103.5-214.5T440-838v-80h80v80q125 14 214.5 103.5T838-520h80v80h-80q-14 125-103.5 214.5T520-122v80h-80Zm238-240q82-82 82-198t-82-198q-82-82-198-82t-198 82q-82 82-82 198t82 198q82 82 198 82t198-82Zm-311-85q-47-47-47-113t47-113q47-47 113-47t113 47q47 47 47 113t-47 113q-47 47-113 47t-113-47Zm169.5-56.5Q560-447 560-480t-23.5-56.5Q513-560 480-560t-56.5 23.5Q400-513 400-480t23.5 56.5Q447-400 480-400t56.5-23.5ZM480-480Z"/></symbol>
<symbol id="ic-nights_stay" viewBox="0 -960 960 960"><path d="M504-465Zm20 385H420l20-12.5q20-12.5 43.5-28t43.5-28l20-12.5q81-6 149.5-49T805-325q-86-8-163-43.5T504-465q-61-61-97-138t-43-163q-77 43-120.5 118.5T200-484v12l-12 5.5q-12 5.5-26.5 11.5T135-443.5l-12 5.5q-2-11-2.5-23t-.5-23q0-146 93-257.5T450-880q-18 99 11 193.5T561-521q71 71 165.5 100T920-410q-26 144-138 237T524-80Zm-284-80h180q25 0 42.5-17.5T480-220q0-25-17-42.5T422-280h-52l-20-48q-14-33-44-52.5T240-400q-50 0-85 34.5T120-280q0 50 35 85t85 35Zm0 80q-83 0-141.5-58.5T40-280q0-83 58.5-141.5T240-480q60 0 109.5 32.5T423-360q57 2 97 42.5t40 97.5q0 58-41 99t-99 41H240Z"/></symbol>
<symbol id="ic-notifications" viewBox="0 -960 960 960"><path d="M160-200v-80h80v-280q0-83 50-147.5T420-792v-28q0-25 17.5-42.5T480-880q25 0 42.5 17.5T540-820v28q80 20 130 84.5T720-560v280h80v80H160Zm320-300Zm0 420q-33 0-56.5-23.5T400-160h160q0 33-23.5 56.5T480-80ZM320-280h320v-280q0-66-47-113t-113-47q-66 0-113 47t-47 113v280Z"/></symbol>
<symbol id="ic-notifications_active" viewBox="0 -960 960 960"><path d="M160-200v-80h80v-280q0-83 50-147.5T420-792v-28q0-25 17.5-42.5T480-880q25 0 42.5 17.5T540-820v28q80 20 130 84.5T720-560v280h80v80H160Zm320 120q-33 0-56.5-23.5T400-160h160q0 33-23.5 56.5T480-80ZM320-280h320v-280q0-66-47-113t-113-47q-66 0-113 47t-47 113v280ZM160-560H80q0-91 36.5-171T218-870l56 58q-54 47-84 113.5T160-560Zm640 0q0-72-30-138.5T686-812l56-58q65 59 101.5 139T880-560h-80Z"/></symbol>
<symbol id="ic-notifications_off" viewBox="0 -960 960 960"><path d="M791-55 646-200H160v-80h80v-280q0-29 6.5-56t18.5-52L55-878l57-57 736 736-57 57ZM320-280h246L320-526v246Zm400-72-80-80v-128q0-66-47-113t-113-47q-22 0-42.5 5.5T399-699l-59-59q20-13 42.5-22.5T420-792v-28q0-25 17.5-42.5T480-880q25 0 42.5 17.5T540-820v28q80 20 130 84.5T720-560v208ZM480-80q-33 0-56.5-23.5T400-160h160q0 33-23.5 56.5T480-80Z"/></symbol>
<symbol id="ic-play_circle" viewBox="0 -960 960 960"><path d="m380-300 280-180-280-180v360ZM480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z"/></symbol>
<symbol id="ic-pause_circle" viewBox="0 0 24 24"><path d="M9 8h2v8H9zm4 0h2v8h-2zm-1-6a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16z"/></symbol>
<symbol id="ic-radio_button_unchecked" viewBox="0 -960 960 960"><path d="M480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Z"/></symbol>
<symbol id="ic-refresh" viewBox="0 -960 960 960"><path d="M480-160q-134 0-227-93t-93-227q0-134 93-227t227-93q69 0 132 28.5T720-690v-110h80v280H520v-80h168q-32-56-87.5-88T480-720q-100 0-170 70t-70 170q0 100 70 170t170 70q77 0 139-44t87-116h84q-28 106-114 173t-196 67Z"/></symbol>
<symbol id="ic-schedule" viewBox="0 -960 960 960"><path d="m612-292 56-56-148-148v-184h-80v216l172 172ZM480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-400Zm0 320q133 0 226.5-93.5T800-480q0-133-93.5-226.5T480-800q-133 0-226.5 93.5T160-480q0 133 93.5 226.5T480-160Z"/></symbol>
<symbol id="ic-schedule-fill" viewBox="0 -960 960 960"><path d="m612-292 56-56-148-148v-184h-80v216l172 172ZM480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Z"/></symbol>
<symbol id="ic-search" viewBox="0 -960 960 960"><path d="M784-120 532-372q-30 24-69 38t-83 14q-109 0-184.5-75.5T120-580q0-109 75.5-184.5T380-840q109 0 184.5 75.5T640-580q0 44-14 83t-38 69l252 252-56 56ZM380-400q75 0 127.5-52.5T560-580q0-75-52.5-127.5T380-760q-75 0-127.5 52.5T200-580q0 75 52.5 127.5T380-400Z"/></symbol>
<symbol id="ic-settings" viewBox="0 -960 960 960"><path d="m370-80-16-128q-13-5-24.5-12T307-235l-119 50L78-375l103-78q-1-7-1-13.5v-27q0-6.5 1-13.5L78-585l110-190 119 50q11-8 23-15t24-12l16-128h220l16 128q13 5 24.5 12t22.5 15l119-50 110 190-103 78q1 7 1 13.5v27q0 6.5-2 13.5l103 78-110 190-118-50q-11 8-23 15t-24 12L590-80H370Zm70-80h79l14-106q31-8 57.5-23.5T639-327l99 41 39-68-86-65q5-14 7-29.5t2-31.5q0-16-2-31.5t-7-29.5l86-65-39-68-99 42q-22-23-48.5-38.5T533-694l-13-106h-79l-14 106q-31 8-57.5 23.5T321-633l-99-41-39 68 86 64q-5 15-7 30t-2 32q0 16 2 31t7 30l-86 65 39 68 99-42q22 23 48.5 38.5T427-266l13 106Zm42-180q58 0 99-41t41-99q0-58-41-99t-99-41q-59 0-99.5 41T342-480q0 58 40.5 99t99.5 41Zm-2-140Z"/></symbol>
<symbol id="ic-task_alt" viewBox="0 -960 960 960"><path d="M480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q65 0 123 19t107 53l-58 59q-38-24-81-37.5T480-800q-133 0-226.5 93.5T160-480q0 133 93.5 226.5T480-160q133 0 226.5-93.5T800-480q0-18-2-36t-6-35l65-65q11 32 17 66t6 70q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm-56-216L254-466l56-56 114 114 400-401 56 56-456 457Z"/></symbol>
<symbol id="ic-upcoming" viewBox="0 -960 960 960"><path d="M160-120q-33 0-56.5-23.5T80-200v-200q0-33 23.5-56.5T160-480h200q0 50 35 85t85 35q50 0 85-35t35-85h200q33 0 56.5 23.5T880-400v200q0 33-23.5 56.5T800-120H160Zm0-80h640v-200H664q-25 55-74.5 87.5T480-280q-60 0-109.5-32.5T296-400H160v200Zm544-328-56-56 142-142 56 56-142 142Zm-448 0L114-670l56-56 142 142-56 56Zm184-112v-200h80v200h-80ZM160-200h640-640Z"/></symbol>
<symbol id="ic-water_drop" viewBox="0 -960 960 960"><path d="M491-200q12-1 20.5-9.5T520-230q0-14-9-22.5t-23-7.5q-41 3-87-22.5T343-375q-2-11-10.5-18t-19.5-7q-14 0-23 10.5t-6 24.5q17 91 80 130t127 35Zm-239.5 26Q160-268 160-408q0-100 79.5-217.5T480-880q161 137 240.5 254.5T800-408q0 140-91.5 234T480-80q-137 0-228.5-94ZM652-230.5Q720-301 720-408q0-73-60.5-165T480-774Q361-665 300.5-573T240-408q0 107 68 177.5T480-160q104 0 172-70.5ZM480-480Z"/></symbol>
<symbol id="ic-wb_sunny" viewBox="0 -960 960 960"><path d="M440-800v-120h80v120h-80Zm0 760v-120h80v120h-80Zm360-400v-80h120v80H800Zm-760 0v-80h120v80H40Zm708-252-56-56 70-72 58 58-72 70ZM198-140l-58-58 72-70 56 56-70 72Zm564 0-70-72 56-56 72 70-58 58ZM212-692l-72-70 58-58 70 72-56 56Zm98 382q-70-70-70-170t70-170q70-70 170-70t170 70q70 70 70 170t-70 170q-70 70-170 70t-170-70Zm283.5-56.5Q640-413 640-480t-46.5-113.5Q547-640 480-640t-113.5 46.5Q320-547 320-480t46.5 113.5Q413-320 480-320t113.5-46.5ZM480-480Z"/></symbol>
<symbol id="ic-wb_twilight" viewBox="0 -960 960 960"><path d="m734-556-56-58 86-84 56 56-86 86ZM80-160v-80h800v80H80Zm360-520v-120h80v120h-80ZM226-558l-84-86 56-56 86 86-58 56Zm71 158h366q-23-54-72-87t-111-33q-62 0-111 33t-72 87Zm-97 80q0-117 81.5-198.5T480-600q117 0 198.5 81.5T760-320H200Zm280-80Z"/></symbol>
<symbol id="ic-tasbih" viewBox="0 -960 960 960"><path d="M480-80q-33 0-56.5-23.5T400-160q0-33 23.5-56.5T480-240q33 0 56.5 23.5T560-160q0 33-23.5 56.5T480-80Zm0-640q-33 0-56.5-23.5T400-800q0-33 23.5-56.5T480-880q33 0 56.5 23.5T560-800q0 33-23.5 56.5T480-720ZM220-260q-33 0-56.5-23.5T140-340q0-33 23.5-56.5T220-420q33 0 56.5 23.5T300-340q0 33-23.5 56.5T220-260Zm520 0q-33 0-56.5-23.5T660-340q0-33 23.5-56.5T740-420q33 0 56.5 23.5T820-340q0 33-23.5 56.5T740-260ZM220-540q-33 0-56.5-23.5T140-620q0-33 23.5-56.5T220-700q33 0 56.5 23.5T300-620q0 33-23.5 56.5T220-540Zm520 0q-33 0-56.5-23.5T660-620q0-33 23.5-56.5T740-700q33 0 56.5 23.5T820-620q0 33-23.5 56.5T740-540ZM480-360q-50 0-85-35t-35-85q0-50 35-85t85-35q50 0 85 35t35 85q0 50-35 85t-85 35Z"/></symbol>
<symbol id="ic-tune" viewBox="0 -960 960 960"><path d="M440-120v-240h80v80h320v80H520v80h-80Zm-320-80v-80h240v80H120Zm160-160v-80H120v-80h160v-80h80v240h-80Zm160-80v-80h400v80H440Zm160-160v-240h80v80h160v80H680v80h-80Zm-480-80v-80h400v80H120Z"/></symbol>
<symbol id="ic-undo" viewBox="0 -960 960 960"><path d="M280-200v-80h284q63 0 109.5-40T720-420q0-60-46.5-100T564-560H312l104 104-56 56-200-200 200-200 56 56-104 104h252q97 0 166.5 63T800-420q0 94-69.5 157T564-200H280Z"/></symbol>
<symbol id="ic-explore" viewBox="0 -960 960 960"><path d="m300-300 280-80 80-280-280 80-80 280Zm180-120q-25 0-42.5-17.5T420-480q0-25 17.5-42.5T480-540q25 0 42.5 17.5T540-480q0 25-17.5 42.5T480-420Zm0 340q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z"/></symbol>
<symbol id="ic-info" viewBox="0 -960 960 960"><path d="M440-280h80v-240h-80v240Zm40-320q17 0 28.5-11.5T520-640q0-17-11.5-28.5T480-680q-17 0-28.5 11.5T440-640q0 17 11.5 28.5T480-600Zm0 520q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z"/></symbol>
<symbol id="ic-bookmark" viewBox="0 -960 960 960"><path d="M200-120v-640q0-33 23.5-56.5T280-840h400q33 0 56.5 23.5T760-760v640L480-240 200-120Zm80-122 200-86 200 86v-518H280v518Zm0-518h400-400Z"/></symbol>
<symbol id="ic-bookmark-fill" viewBox="0 -960 960 960"><path d="M200-120v-640q0-33 23.5-56.5T280-840h400q33 0 56.5 23.5T760-760v640L480-240 200-120Z"/></symbol>
<symbol id="ic-share" viewBox="0 -960 960 960"><path d="M680-80q-50 0-85-35t-35-85q0-6 3-28L282-392q-16 15-37 23.5t-45 8.5q-50 0-85-35t-35-85q0-50 35-85t85-35q24 0 45 8.5t37 23.5l281-164q-2-7-2.5-13.5T560-760q0-50 35-85t85-35q50 0 85 35t35 85q0 50-35 85t-85 35q-24 0-45-8.5T598-672L317-508q2 7 2.5 13.5t.5 14.5q0 8-.5 14.5T317-452l281 164q16-15 37-23.5t45-8.5q50 0 85 35t35 85q0 50-35 85t-85 35Zm0-80q17 0 28.5-11.5T720-200q0-17-11.5-28.5T680-240q-17 0-28.5 11.5T640-200q0 17 11.5 28.5T680-160ZM200-440q17 0 28.5-11.5T240-480q0-17-11.5-28.5T200-520q-17 0-28.5 11.5T160-480q0 17 11.5 28.5T200-440Zm480-280q17 0 28.5-11.5T720-760q0-17-11.5-28.5T680-800q-17 0-28.5 11.5T640-760q0 17 11.5 28.5T680-720Zm0 520ZM200-480Zm480-280Z"/></symbol>
<symbol id="ic-arrow_forward" viewBox="0 -960 960 960"><path d="M647-440H160v-80h487L423-744l57-56 320 320-320 320-57-56 224-224Z"/></symbol>
<symbol id="ic-arrow_upward" viewBox="0 -960 960 960"><path d="M440-160v-487L216-423l-56-57 320-320 320 320-56 57-224-224v487h-80Z"/></symbol>
<symbol id="ic-text_fields" viewBox="0 -960 960 960"><path d="M280-160v-520H80v-120h520v120H400v520H280Zm360 0v-320H520v-120h360v120H760v320H640Z"/></symbol>
<symbol id="ic-collections_bookmark" viewBox="0 -960 960 960"><path d="M320-240q-33 0-56.5-23.5T240-320v-480q0-33 23.5-56.5T320-880h480q33 0 56.5 23.5T880-800v480q0 33-23.5 56.5T800-240H320Zm0-80h480v-480h-80v280l-100-60-100 60v-280H320v480ZM160-80q-33 0-56.5-23.5T80-160v-560h80v560h560v80H160Zm360-720h200-200Zm-200 0h480-480Z"/></symbol>
<symbol id="ic-collections_bookmark-fill" viewBox="0 -960 960 960"><path d="M320-240q-33 0-56.5-23.5T240-320v-480q0-33 23.5-56.5T320-880h480q33 0 56.5 23.5T880-800v480q0 33-23.5 56.5T800-240H320Zm200-560v280l100-60 100 60v-280H520ZM160-80q-33 0-56.5-23.5T80-160v-560h80v560h560v80H160Z"/></symbol>
<symbol id="ic-add" viewBox="0 -960 960 960"><path d="M440-440H200v-80h240v-240h80v240h240v80H520v240h-80v-240Z"/></symbol>
<symbol id="ic-edit" viewBox="0 -960 960 960"><path d="M200-200h57l391-391-57-57-391 391v57Zm-80 80v-170l528-527q12-11 26.5-17t30.5-6q16 0 31 6t26 18l55 56q12 11 17.5 26t5.5 30q0 16-5.5 30.5T817-647L290-120H120Zm640-584-56-56 56 56Zm-141 85-28-29 57 57-29-28Z"/></symbol>
<symbol id="ic-delete" viewBox="0 -960 960 960"><path d="M280-120q-33 0-56.5-23.5T200-200v-520h-40v-80h200v-40h240v40h200v80h-40v520q0 33-23.5 56.5T680-120H280Zm400-600H280v520h400v-520ZM360-280h80v-360h-80v360Zm160 0h80v-360h-80v360ZM280-720v520-520Z"/></symbol>
<symbol id="ic-download" viewBox="0 -960 960 960"><path d="M480-320 280-520l56-58 104 104v-326h80v326l104-104 56 58-200 200ZM240-160q-33 0-56.5-23.5T160-240v-120h80v120h480v-120h80v120q0 33-23.5 56.5T720-160H240Z"/></symbol>
<symbol id="ic-cloud_done" viewBox="0 -960 960 960"><path d="m414-280 226-226-58-58-169 169-84-84-57 57 142 142ZM260-160q-91 0-155.5-63T40-377q0-78 47-139t123-78q25-92 100-149t170-57q117 0 198.5 81.5T760-520q69 8 114.5 59.5T920-340q0 75-52.5 127.5T740-160H260Zm0-80h480q42 0 71-29t29-71q0-42-29-71t-71-29h-60v-80q0-83-58.5-141.5T480-720q-83 0-141.5 58.5T280-520h-20q-58 0-99 41t-41 99q0 58 41 99t99 41Zm220-240Z"/></symbol>
<symbol id="ic-upload" viewBox="0 -960 960 960"><path d="M440-320v-326L336-542l-56-58 200-200 200 200-56 58-104-104v326h-80ZM240-160q-33 0-56.5-23.5T160-240v-120h80v120h480v-120h80v120q0 33-23.5 56.5T720-160H240Z"/></symbol>
<symbol id="ic-backup" viewBox="0 -960 960 960"><path d="M200-120q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h480l160 160v480q0 33-23.5 56.5T760-120H200Zm0-80h560v-446L646-760H200v560Zm280-120q50 0 85-35t35-85q0-50-35-85t-85-35q-50 0-85 35t-35 85q0 50 35 85t85 35ZM240-560h360v-160H240v160Zm-40-86v446-560 114Z"/></symbol>
<symbol id="ic-play_arrow" viewBox="0 -960 960 960"><path d="M320-200v-560l440 280-440 280Z"/></symbol>
<symbol id="ic-pause" viewBox="0 -960 960 960"><path d="M520-200v-560h240v560H520Zm-320 0v-560h240v560H200Zm400-80h80v-400h-80v400Zm-320 0h80v-400h-80v400Zm0-400v400-400Zm320 0v400-400Z"/></symbol>
<symbol id="ic-print" viewBox="0 -960 960 960"><path d="M640-640v-120H320v120h-80v-200h480v200h-80Zm-480 80h640-640Zm560 100q17 0 28.5-11.5T760-500q0-17-11.5-28.5T720-540q-17 0-28.5 11.5T680-500q0 17 11.5 28.5T720-460Zm-80 260v-160H320v160h320Zm80 80H240v-160H80v-240q0-51 35-85.5t85-34.5h560q51 0 85.5 34.5T880-520v240H720v160Zm80-240v-160q0-17-11.5-28.5T760-560H200q-17 0-28.5 11.5T160-520v160h80v-80h480v80h80Z"/></symbol>
<symbol id="ic-remove" viewBox="0 -960 960 960"><path d="M200-440v-80h560v80H200Z"/></symbol>
</svg>`;

const NOTIF_POPOVER_HTML = `<div class="menu status-popover notif-popover" id="notifPopover" role="region" aria-label="حالة الإشعارات" hidden><div class="pop-head"><div class="pop-head-main"><span class="pop-title">إشعارات الأوقات</span><span class="pop-badge" id="notifStateBadge">غير مفعّلة</span></div><button type="button" class="icon-btn sl pop-close-btn" id="notifCloseBtn" aria-label="إغلاق نافذة الإشعارات" title="إغلاق"><svg class="ms s20" aria-hidden="true"><use href="#ic-close"/></svg></button></div><p class="pop-note" id="notifStatusText" hidden></p><div class="notif-actions-row"><a class="btn tonal sl pop-action notif-manage-link" id="notifManageSettingsLink" href="settings.html#settingsAlertsCard"><svg class="ms s16" aria-hidden="true"><use href="#ic-tune"/></svg><span>إدارة الإشعارات</span></a><button type="button" class="btn outlined sl pop-action" id="notifDisableBtn" aria-pressed="false"><svg class="ms s16" aria-hidden="true"><use href="#ic-notifications_off"/></svg><span>تعطيل الإشعار</span></button></div><div class="pop-warn-box" id="notifDefaultLocWarn" role="status" hidden><p class="pop-warn-text" id="notifDefaultLocText">التنبيهات مضبوطة حالياً على الموقع الافتراضي (العمارة). اختر مدينتك أو فعّل GPS لضبط أوقات الصلاة.</p><button type="button" class="btn sl pop-action" id="notifPickCityBtn"><svg class="ms s16" aria-hidden="true"><use href="#ic-location_on"/></svg><span>اختيار مدينتك</span></button></div><ol class="pop-steps" id="notifRecoverySteps" hidden></ol></div>`;

const MODAL_ROOT_HTML = `<div class="modal-root" id="modalRoot" hidden>
  <div class="m-scrim" id="modalScrim"></div>
  <div class="dialog" id="modalDialog" role="dialog" aria-modal="true" aria-labelledby="dlgTitle" tabindex="-1">
    <div class="dlg-head">
      <h3 class="dlg-title" id="dlgTitle"></h3>
      <div class="dlg-actions">
        <button type="button" class="icon-btn sl source-info-btn" id="dlgSourceBtn" aria-expanded="false" aria-controls="dlgSourcePopover" aria-label="مصدر العمل" title="مصدر العمل" hidden><svg class="ms s20" aria-hidden="true"><use href="#ic-info"/></svg></button>
        <button type="button" class="icon-btn sl" id="dlgCloseBtn" aria-label="إغلاق" title="إغلاق"><svg class="ms s20" aria-hidden="true"><use href="#ic-close"/></svg></button>
      </div>
    </div>
    <div class="source-popover dlg-source-popover" id="dlgSourcePopover" role="region" aria-label="مصدر العمل" hidden></div>
    <div class="dlg-body" id="dlgBody"></div>
  </div>
</div>`;

const READER_VIEW_HTML = `<div class="reader-view" id="readerView" role="dialog" aria-modal="true" aria-labelledby="readerTitle" tabindex="-1" hidden>
  <header class="reader-header" id="readerHeader">
    <div class="reader-head-main">
      <button type="button" class="icon-btn sl" id="readerBackBtn" aria-label="رجوع" title="رجوع">
        <svg class="ms s20" aria-hidden="true"><use href="#ic-arrow_forward"/></svg>
      </button>
      <h2 class="reader-title" id="readerTitle"></h2>
      <span class="reader-progress-pct" id="readerProgressPct" aria-live="off" hidden>0%</span>
    </div>
    <div class="reader-toolbar" role="toolbar" aria-label="أدوات القراءة">
      <button type="button" class="icon-btn sl" id="readerSearchBtn" aria-expanded="false" aria-controls="readerSearchBar" aria-label="البحث داخل النص" title="البحث داخل النص">
        <svg class="ms s20" aria-hidden="true"><use href="#ic-search"/></svg>
      </button>
      <button type="button" class="icon-btn sl" id="readerSaveBtn" aria-pressed="false" aria-haspopup="dialog" aria-controls="readerCollectionSheet" aria-label="حفظ في المجموعات" title="حفظ في المجموعات">
        <svg class="ms s20" aria-hidden="true"><use href="#ic-bookmark"/></svg>
      </button>
      <button type="button" class="icon-btn sl" id="readerShareBtn" aria-label="مشاركة أو نسخ النص" title="مشاركة أو نسخ">
        <svg class="ms s20" aria-hidden="true"><use href="#ic-share"/></svg>
      </button>
      <button type="button" class="icon-btn sl" id="readerGuideBtn" aria-haspopup="dialog" aria-controls="readerGuideSheet" aria-label="إرشادات التحضير والوضوء" title="التحضير والوضوء">
        <svg class="ms s20" aria-hidden="true"><use href="#ic-water_drop"/></svg>
      </button>
      <button type="button" class="icon-btn sl" id="readerReciteDockBtn" aria-expanded="false" aria-controls="readerReciteDock" aria-label="شريط التلاوة والتمرير التلقائي" title="التمرير التلقائي وإبقاء الشاشة">
        <svg class="ms s20" aria-hidden="true"><use href="#ic-play_circle"/></svg>
      </button>
      <button type="button" class="icon-btn sl" id="readerCounterBtn" aria-expanded="false" aria-controls="readerCounterStrip" aria-label="عداد التكرار داخل القارئ" title="عداد التكرار">
        <svg class="ms s20" aria-hidden="true"><use href="#ic-tasbih"/></svg>
      </button>
      <button type="button" class="icon-btn sl" id="readerTypoBtn" aria-haspopup="dialog" aria-expanded="false" aria-controls="readerTypoPopover" aria-label="إعدادات الخط والمظهر" title="الخط والمظهر">
        <svg class="ms s20" aria-hidden="true"><use href="#ic-text_fields"/></svg>
      </button>
      <button type="button" class="icon-btn sl source-info-btn" id="readerSourceBtn" aria-expanded="false" aria-controls="readerSourcePopover" aria-label="مصدر العمل" title="مصدر العمل" hidden>
        <svg class="ms s20" aria-hidden="true"><use href="#ic-info"/></svg>
      </button>
    </div>
    <div class="reader-progress-track" id="readerProgressBar" role="progressbar" aria-label="تقدم القراءة" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" hidden>
      <div class="reader-progress-fill" id="readerProgressFill"></div>
    </div>
  </header>

  <div class="reader-search-bar" id="readerSearchBar" role="search" aria-label="البحث داخل النص" hidden>
    <div class="reader-search-input-wrap">
      <svg class="ms s18" aria-hidden="true"><use href="#ic-search"/></svg>
      <input type="search" id="readerSearchInput" placeholder="ابحث داخل النص (بدون تشكيل)..." aria-label="البحث داخل النص" autocomplete="off">
      <span class="reader-search-count" id="readerSearchCount" role="status" aria-live="polite"></span>
    </div>
    <div class="reader-search-nav">
      <button type="button" class="icon-btn sl" id="readerSearchPrevBtn" aria-label="النتيجة السابقة" title="السابق" disabled>
        <svg class="ms s20" aria-hidden="true"><use href="#ic-keyboard_arrow_up"/></svg>
      </button>
      <button type="button" class="icon-btn sl" id="readerSearchNextBtn" aria-label="النتيجة التالية" title="التالي" disabled>
        <svg class="ms s20" aria-hidden="true"><use href="#ic-keyboard_arrow_down"/></svg>
      </button>
      <button type="button" class="icon-btn sl" id="readerSearchCloseBtn" aria-label="إغلاق شريط البحث" title="إغلاق">
        <svg class="ms s20" aria-hidden="true"><use href="#ic-close"/></svg>
      </button>
    </div>
  </div>

  <div class="source-popover reader-source-popover" id="readerSourcePopover" role="region" aria-label="مصدر العمل" hidden></div>

  <div class="reader-typo-popover" id="readerTypoPopover" role="region" aria-label="إعدادات الخط والمظهر" hidden>
    <div class="typo-row">
      <div class="typo-row-head">
        <span>حجم الخط</span>
        <span class="typo-val" id="readerFontSizeVal">17px</span>
      </div>
      <div class="typo-size-controls">
        <button type="button" class="typo-step-btn sl" id="readerFontDecBtn" aria-label="تصغير الخط">−</button>
        <input type="range" id="readerFontRange" min="14" max="30" step="1" value="17" aria-label="شريط حجم الخط">
        <button type="button" class="typo-step-btn sl" id="readerFontIncBtn" aria-label="تكبير الخط">+</button>
      </div>
    </div>
    <div class="typo-row">
      <div class="typo-row-head">
        <span>تباعد الأسطر</span>
        <span class="typo-val" id="readerLineHeightVal">2.15</span>
      </div>
      <div class="typo-seg" id="readerLineHeightGroup" role="group" aria-label="تباعد الأسطر">
        <button type="button" class="typo-seg-btn sl" data-lh="1.8" aria-pressed="false">مدمج</button>
        <button type="button" class="typo-seg-btn sl" data-lh="2.15" aria-pressed="true">مريح</button>
        <button type="button" class="typo-seg-btn sl" data-lh="2.5" aria-pressed="false">واسع</button>
      </div>
    </div>
    <label class="typo-sepia-row">
      <span>خلفية دافئة للقراءة (سيبيا)</span>
      <span class="sw"><input type="checkbox" id="readerSepiaToggle" aria-label="تفعيل خلفية القراءة الدافئة"><span class="thumb"></span></span>
    </label>
    <label class="typo-toggle-row">
      <span>عرض التشكيل والحركات</span>
      <span class="sw"><input type="checkbox" id="readerTashkeelToggle" checked aria-label="عرض التشكيل والحركات في النص"><span class="thumb"></span></span>
    </label>
    <div class="typo-row">
      <div class="typo-row-head">
        <span>سرعة التمرير التلقائي</span>
        <span class="typo-val" id="readerAutoScrollSpeedVal">متوسط</span>
      </div>
      <div class="typo-seg" id="readerAutoScrollSpeedGroup" role="group" aria-label="سرعة التمرير التلقائي">
        <button type="button" class="typo-seg-btn sl" data-speed="16" aria-pressed="false">بطيء</button>
        <button type="button" class="typo-seg-btn sl" data-speed="28" aria-pressed="true">متوسط</button>
        <button type="button" class="typo-seg-btn sl" data-speed="44" aria-pressed="false">سريع</button>
      </div>
    </div>
    <label class="typo-toggle-row" id="readerKeepAwakeRow">
      <span>إبقاء الشاشة مضاءة أثناء القراءة</span>
      <span class="sw"><input type="checkbox" id="readerKeepAwakeToggle" checked aria-label="إبقاء الشاشة مضاءة أثناء القراءة"><span class="thumb"></span></span>
    </label>
  </div>

  <div class="reader-scroll" id="readerScroll">
    <div class="reader-canvas">
      <div class="reader-resume-chip" id="readerResumeChip" role="status" hidden>
        <button type="button" class="reader-resume-btn sl" id="readerResumeBtn">
          <svg class="ms s18" aria-hidden="true"><use href="#ic-history"/></svg>
          <span id="readerResumeLabel">متابعة القراءة من آخر موضع</span>
        </button>
        <button type="button" class="reader-resume-dismiss sl" id="readerResumeDismissBtn" aria-label="إخفاء إشعار المتابعة">
          <svg class="ms s16" aria-hidden="true"><use href="#ic-close"/></svg>
        </button>
      </div>
      <div id="readerBody" class="reader-body"></div>
    </div>
  </div>

  <button type="button" class="reader-scroll-top sl" id="readerScrollTopBtn" aria-label="العودة إلى أعلى النص" title="العودة إلى أعلى النص" hidden>
    <svg class="ms s20" aria-hidden="true"><use href="#ic-arrow_upward"/></svg>
  </button>

  <div class="reader-recite-dock" id="readerReciteDock" role="region" aria-label="أدوات التلاوة والتمرير التلقائي" hidden>
    <button type="button" class="recite-dock-btn recite-play-btn sl" id="readerAutoScrollToggleBtn" aria-pressed="false" aria-label="تشغيل التمرير التلقائي" title="تشغيل التمرير التلقائي">
      <svg class="ms s20" aria-hidden="true"><use href="#ic-play_arrow"/></svg>
      <span class="recite-play-label" id="readerAutoScrollLabel">تمرير</span>
    </button>
    <div class="recite-speed-group" role="group" aria-label="سرعة التمرير التلقائي">
      <button type="button" class="recite-step-btn sl" id="readerSpeedDecBtn" aria-label="تقليل سرعة التمرير" title="أبطأ">
        <svg class="ms s18" aria-hidden="true"><use href="#ic-remove"/></svg>
      </button>
      <span class="recite-speed-val" id="readerSpeedVal" aria-live="polite">2×</span>
      <button type="button" class="recite-step-btn sl" id="readerSpeedIncBtn" aria-label="زيادة سرعة التمرير" title="أسرع">
        <svg class="ms s18" aria-hidden="true"><use href="#ic-add"/></svg>
      </button>
    </div>
    <button type="button" class="recite-dock-btn recite-awake-btn sl" id="readerKeepAwakeBtn" aria-pressed="true" aria-label="إبقاء الشاشة مضاءة" title="إبقاء الشاشة مضاءة">
      <svg class="ms s18" aria-hidden="true"><use href="#ic-wb_sunny"/></svg>
      <span class="recite-awake-label" id="readerKeepAwakeLabel">الشاشة</span>
    </button>
    <button type="button" class="recite-close-btn sl" id="readerReciteDockCloseBtn" aria-label="إغلاق شريط التلاوة" title="إخفاء الشريط">
      <svg class="ms s18" aria-hidden="true"><use href="#ic-close"/></svg>
    </button>
    <div class="reader-counter-strip" id="readerCounterStrip" role="region" aria-label="عداد التكرار السريع" hidden>
      <div class="reader-counter-targets" id="readerCounterTargets" role="group" aria-label="العدد المستهدف للتكرار"></div>
      <div class="reader-counter-controls">
        <button type="button" class="btn btn-primary sl reader-counter-tap" id="readerCounterTapBtn" aria-label="اضغط للعد">
          <span class="reader-counter-val" id="readerCounterVal">0</span>
          <span class="reader-counter-goal" id="readerCounterGoal">مفتوح</span>
        </button>
        <button type="button" class="recite-step-btn sl" id="readerCounterUndoBtn" aria-label="تراجع عن آخر عدة" title="تراجع" disabled>
          <svg class="ms s18" aria-hidden="true"><use href="#ic-undo"/></svg>
        </button>
        <button type="button" class="recite-step-btn sl" id="readerCounterResetBtn" aria-label="تصفير عداد التكرار" title="تصفير" disabled>
          <svg class="ms s18" aria-hidden="true"><use href="#ic-refresh"/></svg>
        </button>
        <button type="button" class="btn tonal sl reader-full-tasbih-btn" id="readerFullTasbihBtn" aria-label="فتح المسبحة الكاملة">
          <svg class="ms s16" aria-hidden="true"><use href="#ic-tasbih"/></svg>
          <span>المسبحة</span>
        </button>
      </div>
    </div>
  </div>

  <div class="reader-sheet-root" id="readerGuideSheet" hidden>
    <div class="reader-sheet-scrim" id="readerGuideScrim"></div>
    <div class="reader-sheet" id="readerGuideDialog" role="dialog" aria-modal="true" aria-labelledby="readerGuideTitle" tabindex="-1">
      <div class="reader-sheet-handle" aria-hidden="true"></div>
      <div class="reader-sheet-head">
        <h3 class="reader-sheet-title" id="readerGuideTitle"><svg class="ms s18" aria-hidden="true"><use href="#ic-water_drop"/></svg>إرشادات التحضير والوضوء</h3>
        <button type="button" class="icon-btn sl" id="readerGuideCloseBtn" aria-label="إغلاق إرشادات التحضير"><svg class="ms s20" aria-hidden="true"><use href="#ic-close"/></svg></button>
      </div>
      <div class="reader-sheet-body" id="readerGuideBody"></div>
    </div>
  </div>

  <div class="reader-sheet-root" id="readerCollectionSheet" hidden>
    <div class="reader-sheet-scrim" id="readerCollectionScrim"></div>
    <div class="reader-sheet" id="readerCollectionDialog" role="dialog" aria-modal="true" aria-labelledby="readerCollectionTitle" tabindex="-1">
      <div class="reader-sheet-handle" aria-hidden="true"></div>
      <div class="reader-sheet-head">
        <h3 class="reader-sheet-title" id="readerCollectionTitle"><svg class="ms s18" aria-hidden="true"><use href="#ic-collections_bookmark"/></svg>حفظ في مجموعة</h3>
        <button type="button" class="icon-btn sl" id="readerCollectionCloseBtn" aria-label="إغلاق نافذة المجموعات"><svg class="ms s20" aria-hidden="true"><use href="#ic-close"/></svg></button>
      </div>
      <div class="reader-sheet-body">
        <div class="col-pick-list" id="readerCollectionList"></div>
        <form class="col-new-form" id="readerNewColForm">
          <input type="text" class="col-new-input" id="readerNewColInput" placeholder="إنشاء مجموعة جديدة..." maxlength="40" aria-label="اسم المجموعة الجديدة">
          <button type="submit" class="btn sl lib-btn-sm" id="readerNewColSubmitBtn">إضافة</button>
        </form>
      </div>
    </div>
  </div>
</div>`;

const TASBIH_MODAL_HTML = `<div class="modal-root tasbih-modal-root" id="tasbihModalRoot" hidden>
  <div class="m-scrim" id="tasbihModalScrim"></div>
  <div class="dialog tasbih-dialog" id="tasbihModalDialog" role="dialog" aria-modal="true" aria-labelledby="tasbihDlgTitle" tabindex="-1">
    <div class="dlg-head">
      <h3 class="dlg-title" id="tasbihDlgTitle">مسبحة الذكر</h3>
      <div class="dlg-actions tasbih-dlg-actions">
        <span class="tracker-pill tasbih-header-daily" id="tasbihDailyTotal">تسبيح اليوم: 0</span>
        <button type="button" class="icon-btn sl" id="tasbihDlgCloseBtn" aria-label="إغلاق المسبحة" title="إغلاق"><svg class="ms s20" aria-hidden="true"><use href="#ic-close"/></svg></button>
      </div>
    </div>
    <div class="dlg-body" id="tasbihDlgBody">
      <div class="tasbih-preset-bar">
        <div class="tasbih-select-wrap" id="tasbihSelectWrap">
          <button type="button" class="tasbih-dropdown-trigger sl" id="tasbihPresetSelect" aria-haspopup="listbox" aria-expanded="false" aria-controls="tasbihPresetMenu" aria-label="اختيار صيغة التسبيح">
            <span class="tasbih-dropdown-label" id="tasbihPresetLabel">تسبيح الزهراء</span>
            <svg class="ms s18 tasbih-select-chev" aria-hidden="true"><use href="#ic-expand_more"/></svg>
          </button>
          <div class="tasbih-dropdown-menu" id="tasbihPresetMenu" role="listbox" aria-label="صيغ التسبيح" hidden></div>
        </div>
        <button type="button" class="btn tonal sl tasbih-add-custom-btn" id="tasbihAddCustomBtn" aria-haspopup="dialog" aria-controls="tasbihCustomModalRoot">
          <svg class="ms s16" aria-hidden="true"><use href="#ic-add"/></svg>
          <span>إضافة ذكر</span>
        </button>
      </div>
      <div class="tasbih-saved-list" id="tasbihSavedList" role="group" aria-label="الأذكار المحفوظة" hidden></div>
      <div class="tasbih-stages" id="tasbihStages" hidden></div>
      <div class="tasbih-complete-banner" id="tasbihCompleteBanner" role="status" aria-live="polite" hidden>
        <span class="tasbih-complete-text">
          <svg class="ms s20" aria-hidden="true"><use href="#ic-check_circle-fill"/></svg>
          <span id="tasbihCompleteMsg">تقبل الله! أتممت الذكر</span>
        </span>
        <button type="button" class="btn btn-primary btn-sm sl tasbih-new-round-btn" id="tasbihNewRoundBtn">
          <svg class="ms s16" aria-hidden="true"><use href="#ic-refresh"/></svg>
          <span>جولة جديدة</span>
        </button>
      </div>
      <div class="tasbih-tap-wrap">
        <div class="tasbih-dhikr-label" id="tasbihDhikrLabel">الله أكبر</div>
        <button type="button" class="tasbih-tap-btn sl" id="tasbihTapBtn" aria-label="عداد التسبيح">
          <svg class="tasbih-ring" viewBox="0 0 184 184" aria-hidden="true">
            <circle class="tasbih-ring-track" cx="92" cy="92" r="85"></circle>
            <circle class="tasbih-ring-fill" id="tasbihRingFill" cx="92" cy="92" r="85" stroke-dasharray="534.07" stroke-dashoffset="534.07"></circle>
          </svg>
          <span class="tasbih-count-main" id="tasbihCountMain">0</span>
          <span class="tasbih-count-sub" id="tasbihCountSub">من 34</span>
        </button>
        <div class="tasbih-total-line" id="tasbihTotalLine" hidden></div>
      </div>
      <div class="tasbih-actions">
        <button type="button" class="btn tonal sl" id="tasbihUndoBtn" aria-label="تراجع عن آخر تسبيحة">
          <svg class="ms s18" aria-hidden="true"><use href="#ic-undo"/></svg>
          <span>تراجع</span>
        </button>
        <button type="button" class="btn outlined sl" id="tasbihResetBtn" aria-label="إعادة تصفير العداد" aria-haspopup="dialog" aria-controls="tasbihResetModalRoot">
          <svg class="ms s18" aria-hidden="true"><use href="#ic-refresh"/></svg>
          <span>تصفير</span>
        </button>
      </div>
    </div>
  </div>
</div>`;

const TASBIH_SUBMODALS_HTML = `<div class="modal-root tasbih-submodal-root" id="tasbihResetModalRoot" hidden>
  <div class="m-scrim" id="tasbihResetModalScrim"></div>
  <div class="dialog tasbih-submodal-dialog" id="tasbihResetModalDialog" role="dialog" aria-modal="true" aria-labelledby="tasbihResetDlgTitle" tabindex="-1">
    <div class="dlg-head">
      <h3 class="dlg-title" id="tasbihResetDlgTitle">تأكيد تصفير العداد</h3>
      <div class="dlg-actions">
        <button type="button" class="icon-btn sl" id="tasbihResetDlgCloseBtn" aria-label="إغلاق" title="إغلاق"><svg class="ms s20" aria-hidden="true"><use href="#ic-close"/></svg></button>
      </div>
    </div>
    <div class="dlg-body tasbih-submodal-body">
      <p class="tasbih-reset-confirm-text" id="tasbihResetConfirmText">هل تريد تصفير عداد التسبيح الحالي؟</p>
      <div class="tasbih-submodal-actions">
        <button type="button" class="btn outlined sl" id="tasbihResetCancelBtn">إلغاء</button>
        <button type="button" class="btn btn-danger sl" id="tasbihResetConfirmBtn">تأكيد تصفير</button>
      </div>
    </div>
  </div>
</div>
<div class="modal-root tasbih-submodal-root" id="tasbihCustomModalRoot" hidden>
  <div class="m-scrim" id="tasbihCustomModalScrim"></div>
  <div class="dialog tasbih-submodal-dialog" id="tasbihCustomModalDialog" role="dialog" aria-modal="true" aria-labelledby="tasbihCustomDlgTitle" tabindex="-1">
    <div class="dlg-head">
      <h3 class="dlg-title" id="tasbihCustomDlgTitle">إضافة ذكر مخصص</h3>
      <div class="dlg-actions">
        <button type="button" class="icon-btn sl" id="tasbihCustomDlgCloseBtn" aria-label="إغلاق" title="إغلاق"><svg class="ms s20" aria-hidden="true"><use href="#ic-close"/></svg></button>
      </div>
    </div>
    <form class="dlg-body tasbih-submodal-body" id="tasbihCustomForm">
      <div class="tasbih-custom-field-group">
        <label for="tasbihCustomLabelInput">اسم الذكر:</label>
        <input type="text" class="tasbih-custom-name-input" id="tasbihCustomLabelInput" maxlength="60" placeholder="مثلاً: اللهم صل على محمد وآل محمد" aria-label="اسم الذكر المخصص" autocomplete="off">
      </div>
      <div class="tasbih-custom-target-group">
        <label for="tasbihCustomTargetInput">الهدف الاختياري:</label>
        <input type="number" class="tasbih-custom-target-input" id="tasbihCustomTargetInput" min="1" max="10000" inputmode="numeric" placeholder="مفتوح" aria-label="العدد المستهدف للذكر المخصص">
      </div>
      <div class="tasbih-submodal-actions">
        <button type="button" class="btn outlined sl" id="tasbihCustomCancelBtn">إلغاء</button>
        <button type="submit" class="btn btn-primary sl tasbih-custom-save-btn" id="tasbihCustomSaveBtn">
          <svg class="ms s16" aria-hidden="true"><use href="#ic-add"/></svg>
          <span id="tasbihCustomSaveLabel">حفظ الذكر</span>
        </button>
      </div>
    </form>
  </div>
</div>`;

function insertBeforeAnchorOrBody(html, anchorIds = []) {
  if (typeof document === "undefined" || !document.body) return;
  for (const id of anchorIds) {
    const anchor = document.getElementById(id);
    if (anchor && anchor.parentNode === document.body) {
      anchor.insertAdjacentHTML("beforebegin", html);
      return;
    }
  }
  document.body.insertAdjacentHTML("beforeend", html);
}

function ensureSvgSprite() {
  if (typeof document === "undefined" || !document.body) return null;
  const existing = document.getElementById("sharedSvgSprite");
  if (existing) return existing;
  if (document.getElementById("ic-pause_circle")) return document.getElementById("ic-pause_circle").closest("svg");
  document.body.insertAdjacentHTML("afterbegin", SVG_SPRITE_HTML);
  return document.getElementById("sharedSvgSprite");
}

function ensureModalRoot() {
  if (typeof document === "undefined" || !document.body) return null;
  const existing = document.getElementById("modalRoot");
  if (existing) return existing;
  insertBeforeAnchorOrBody(MODAL_ROOT_HTML, ["catModalRoot", "bottomNav"]);
  return document.getElementById("modalRoot");
}

const BOTTOM_NAV_DOCK_MAX_WIDTH = 839;
const RAPID_KEYBOARD_NAV_MS = 250;
const POINTER_SUPPRESS_MS = 500;
const FOCUS_NAV_KEYS = new Set([
  "Tab",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown"
]);
const IGNORED_FOCUS_CONTAINERS = "#appBar, #bottomNav, #stickyClockBar, #modalRoot, #readerView, #tasbihModalRoot, #tasbihResetModalRoot, #tasbihCustomModalRoot, #catModalRoot";

const chromeSyncState = {
  initialized: false,
  resizeObserver: null,
  mutationObserver: null
};

const focusGuardState = {
  initialized: false,
  lastInputWasKeyboard: false,
  lastKeyboardEventAt: 0,
  lastPointerEventAt: 0,
  isRapidKeyboardNav: false
};

function getNowMs() {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function isElementRendered(el) {
  if (!el || typeof window === "undefined" || typeof window.getComputedStyle !== "function") return false;
  const style = window.getComputedStyle(el);
  return style.display !== "none" && style.visibility !== "hidden";
}

function isBottomNavDocked(bottomNav) {
  if (!bottomNav || typeof window === "undefined") return false;
  if (window.innerWidth > BOTTOM_NAV_DOCK_MAX_WIDTH) return false;
  return isElementRendered(bottomNav);
}

export function syncChromeHeights() {
  if (typeof document === "undefined" || !document.documentElement) {
    return { appBarH: 56, stickyClockH: 0, bottomNavH: 0 };
  }
  const root = document.documentElement;
  const appBar = document.getElementById("appBar");
  const stickyClockBar = document.getElementById("stickyClockBar");
  const bottomNav = document.getElementById("bottomNav");

  let appBarH = 56;
  if (appBar && isElementRendered(appBar)) {
    appBarH = Math.max(48, Math.round(appBar.getBoundingClientRect().height || appBar.offsetHeight || 56));
  }
  root.style.setProperty("--app-bar-h", `${appBarH}px`);

  let stickyClockH = 0;
  if (stickyClockBar && stickyClockBar.classList.contains("is-visible") && isElementRendered(stickyClockBar)) {
    stickyClockH = Math.max(0, Math.round(stickyClockBar.getBoundingClientRect().height || stickyClockBar.offsetHeight || 0));
  }
  root.style.setProperty("--sticky-clock-h", `${stickyClockH}px`);

  let bottomNavH = 0;
  if (isBottomNavDocked(bottomNav)) {
    bottomNavH = Math.max(0, Math.round(bottomNav.getBoundingClientRect().height || bottomNav.offsetHeight || 64));
  }
  root.style.setProperty("--bottom-nav-h", `${bottomNavH}px`);

  return { appBarH, stickyClockH, bottomNavH };
}

function initChromeHeightSync() {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  syncChromeHeights();
  if (chromeSyncState.initialized) return;
  chromeSyncState.initialized = true;

  window.addEventListener("resize", syncChromeHeights, { passive: true });

  const appBar = document.getElementById("appBar");
  const stickyClockBar = document.getElementById("stickyClockBar");
  const bottomNav = document.getElementById("bottomNav");

  if (typeof ResizeObserver === "function") {
    chromeSyncState.resizeObserver = new ResizeObserver(() => {
      syncChromeHeights();
    });
    if (appBar) chromeSyncState.resizeObserver.observe(appBar);
    if (stickyClockBar) chromeSyncState.resizeObserver.observe(stickyClockBar);
    if (bottomNav) chromeSyncState.resizeObserver.observe(bottomNav);
  }

  if (stickyClockBar && typeof MutationObserver === "function") {
    chromeSyncState.mutationObserver = new MutationObserver(() => {
      syncChromeHeights();
    });
    chromeSyncState.mutationObserver.observe(stickyClockBar, {
      attributes: true,
      attributeFilter: ["class"]
    });
  }

  if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === "function") {
    document.fonts.ready.then(() => syncChromeHeights()).catch(() => {});
  }
}

function matchesFocusVisible(el) {
  if (!el || typeof el.matches !== "function") return false;
  try {
    return el.matches(":focus-visible");
  } catch {
    return false;
  }
}

function readFocusSafeGap() {
  if (typeof document === "undefined" || typeof window === "undefined" || typeof window.getComputedStyle !== "function") {
    return 16;
  }
  const raw = window.getComputedStyle(document.documentElement).getPropertyValue("--focus-safe-gap");
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 16;
}

function getFocusedTargetBounds(target) {
  const rect = target.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;
  let top = rect.top;
  let bottom = rect.bottom;
  const swWrap = typeof target.closest === "function" ? target.closest(".sw") : null;
  if (swWrap) {
    const swRect = swWrap.getBoundingClientRect();
    if (swRect.width > 0 || swRect.height > 0) {
      top = Math.min(top, swRect.top);
      bottom = Math.max(bottom, swRect.bottom);
    }
  }
  return { top, bottom, height: bottom - top };
}

function getObstacleBounds() {
  const viewportHeight = (window.visualViewport && window.visualViewport.height) || window.innerHeight || 0;
  let topBound = 0;

  const appBar = document.getElementById("appBar");
  let appBarBottom = 0;
  if (appBar && isElementRendered(appBar)) {
    const r = appBar.getBoundingClientRect();
    if (r.height > 0) {
      appBarBottom = Math.max(0, r.bottom);
      topBound = Math.max(topBound, appBarBottom);
    }
  }

  const stickyClockBar = document.getElementById("stickyClockBar");
  if (stickyClockBar && stickyClockBar.classList.contains("is-visible") && isElementRendered(stickyClockBar)) {
    const r = stickyClockBar.getBoundingClientRect();
    const h = stickyClockBar.offsetHeight || r.height || 0;
    if (h > 0) {
      topBound = Math.max(topBound, r.bottom, appBarBottom + h);
    }
  }

  let bottomBound = viewportHeight;
  const bottomNav = document.getElementById("bottomNav");
  if (isBottomNavDocked(bottomNav)) {
    const r = bottomNav.getBoundingClientRect();
    if (r.height > 0 && r.top > 0 && r.top < viewportHeight) {
      bottomBound = Math.min(bottomBound, r.top);
    }
  }

  return { topBound, bottomBound };
}

function scrollWindowVertical(deltaY, useInstant) {
  if (typeof window === "undefined" || typeof window.scrollBy !== "function") return;
  if (useInstant) {
    const root = document.documentElement;
    const prevScrollBehavior = root ? root.style.scrollBehavior : "";
    if (root) root.style.scrollBehavior = "auto";
    try {
      window.scrollBy({ top: deltaY, behavior: "auto" });
    } finally {
      if (root) root.style.scrollBehavior = prevScrollBehavior;
    }
    return;
  }
  window.scrollBy({ top: deltaY, behavior: "smooth" });
}

function ensureFocusedElementClear(target) {
  if (!target || typeof Element === "undefined" || !(target instanceof Element)) return;
  if (target.closest(IGNORED_FOCUS_CONTAINERS)) return;
  if (!target.closest("main.wrap")) return;

  const bounds = getFocusedTargetBounds(target);
  if (!bounds) return;

  const { topBound, bottomBound } = getObstacleBounds();
  const safeGap = readFocusSafeGap();
  const safeTop = topBound + safeGap;
  const safeBottom = bottomBound - safeGap;
  if (safeBottom <= safeTop) return;

  let deltaY = 0;
  if (bounds.top < safeTop) {
    deltaY = bounds.top - safeTop;
  } else if (bounds.bottom > safeBottom) {
    deltaY = bounds.bottom - safeBottom;
  }

  if (Math.abs(deltaY) <= 1) return;

  const prefersReducedMotion =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const useInstant = prefersReducedMotion || focusGuardState.isRapidKeyboardNav;
  scrollWindowVertical(deltaY, useInstant);
}

function initFocusScrollGuard() {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  if (focusGuardState.initialized) return;
  focusGuardState.initialized = true;

  const markPointerInput = () => {
    focusGuardState.lastInputWasKeyboard = false;
    focusGuardState.isRapidKeyboardNav = false;
    focusGuardState.lastPointerEventAt = getNowMs();
  };

  document.addEventListener("pointerdown", markPointerInput, { capture: true, passive: true });
  document.addEventListener("mousedown", markPointerInput, { capture: true, passive: true });
  document.addEventListener("touchstart", markPointerInput, { capture: true, passive: true });

  document.addEventListener("keydown", e => {
    if (!e || !FOCUS_NAV_KEYS.has(e.key)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const now = getNowMs();
    focusGuardState.isRapidKeyboardNav =
      focusGuardState.lastKeyboardEventAt > 0 && now - focusGuardState.lastKeyboardEventAt < RAPID_KEYBOARD_NAV_MS;
    focusGuardState.lastKeyboardEventAt = now;
    focusGuardState.lastInputWasKeyboard = true;
  }, true);

  document.addEventListener("focusin", e => {
    const target = e && e.target;
    if (!target || typeof Element === "undefined" || !(target instanceof Element)) return;
    const now = getNowMs();
    const isRecentPointer =
      !focusGuardState.lastInputWasKeyboard &&
      focusGuardState.lastPointerEventAt > 0 &&
      now - focusGuardState.lastPointerEventAt < POINTER_SUPPRESS_MS;
    if (isRecentPointer) return;
    if (!focusGuardState.lastInputWasKeyboard && !matchesFocusVisible(target)) return;
    ensureFocusedElementClear(target);
  }, true);
}

function isNodeInsideContainer(container, node) {
  if (!container || !node) return false;
  if (container === node) return true;
  if (typeof container.contains === "function") {
    try {
      return Boolean(container.contains(node));
    } catch {}
  }
  let cur = node.parentNode;
  while (cur) {
    if (cur === container) return true;
    cur = cur.parentNode;
  }
  return false;
}

function focusElementSafely(el) {
  if (!el || typeof el.focus !== "function") return false;
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
  return true;
}

export function preserveFocusAcrossRender(container, renderFn, options = {}) {
  if (typeof renderFn !== "function") return;
  if (!container || typeof document === "undefined") {
    renderFn();
    return;
  }

  const prevActive = document.activeElement;
  const wasInside =
    Boolean(prevActive) &&
    prevActive !== document.body &&
    prevActive !== document.documentElement &&
    isNodeInsideContainer(container, prevActive);

  if (!wasInside) {
    renderFn();
    return;
  }

  const { getFocusKey, resolveTarget, getFallbackTarget } = options || {};
  const focusKey = typeof getFocusKey === "function"
    ? getFocusKey(prevActive)
    : (prevActive.id || null);

  renderFn();

  const curActive = document.activeElement;
  const isDisconnected = prevActive.isConnected === false;
  const focusDropped =
    !curActive ||
    curActive === document.body ||
    curActive === document.documentElement ||
    !isNodeInsideContainer(container, curActive);

  if (!isDisconnected && !focusDropped) return;

  let nextTarget = null;
  if (focusKey != null && focusKey !== "") {
    if (typeof resolveTarget === "function") {
      nextTarget = resolveTarget(focusKey, container);
    } else if (typeof document.getElementById === "function") {
      const byId = document.getElementById(focusKey);
      if (byId && isNodeInsideContainer(container, byId)) {
        nextTarget = byId;
      }
    }
    if (!nextTarget && typeof container.querySelector === "function") {
      try {
        const escaped = typeof CSS !== "undefined" && typeof CSS.escape === "function"
          ? CSS.escape(String(focusKey))
          : String(focusKey).replace(/[^a-zA-Z0-9_-]/g, "\\$&");
        nextTarget = container.querySelector(`#${escaped}`);
      } catch {}
    }
  }

  if (!nextTarget && typeof getFallbackTarget === "function") {
    nextTarget = getFallbackTarget(container);
  }

  focusElementSafely(nextTarget);
}

function ensureNotifPopover() {
  if (typeof document === "undefined") return null;
  const existing = document.getElementById("notifPopover");
  if (existing) return existing;
  const wrap = document.getElementById("notifMenuWrap");
  if (!wrap) return null;
  wrap.insertAdjacentHTML("beforeend", NOTIF_POPOVER_HTML);
  return document.getElementById("notifPopover");
}

export function ensureSharedShell() {
  ensureSvgSprite();
  ensureNotifPopover();
  ensureModalRoot();
  initChromeHeightSync();
  initFocusScrollGuard();
}

export function ensureReaderOverlay() {
  if (typeof document === "undefined" || !document.body) return null;
  const existing = document.getElementById("readerView");
  if (existing) return existing;
  insertBeforeAnchorOrBody(READER_VIEW_HTML, ["modalRoot", "catModalRoot", "bottomNav"]);
  return document.getElementById("readerView");
}

export function ensureTasbihSubModals() {
  if (typeof document === "undefined" || !document.body) return null;
  if (!document.getElementById("tasbihResetModalRoot") || !document.getElementById("tasbihCustomModalRoot")) {
    insertBeforeAnchorOrBody(TASBIH_SUBMODALS_HTML, ["bottomNav"]);
  }
  return {
    resetRoot: document.getElementById("tasbihResetModalRoot"),
    customRoot: document.getElementById("tasbihCustomModalRoot")
  };
}

export function ensureTasbihOverlay() {
  if (typeof document === "undefined" || !document.body) return null;
  ensureTasbihSubModals();
  if (document.body.dataset && document.body.dataset.page === "tracker") return null;
  let root = document.getElementById("tasbihModalRoot");
  if (!root) {
    insertBeforeAnchorOrBody(TASBIH_MODAL_HTML, ["tasbihResetModalRoot", "bottomNav"]);
    root = document.getElementById("tasbihModalRoot");
  }
  if (root) {
    const fab = document.getElementById("tasbihFab");
    if (fab && fab.getAttribute("aria-controls") !== "tasbihModalRoot") {
      fab.setAttribute("aria-controls", "tasbihModalRoot");
    }
  }
  return root;
}
