// Aerolume wireflow — shared helpers (shapes, icons, widgets). Plain globals, no build.
const ICONS = {
home:'<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
folder:'<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
'folder-open':'<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/>',
layers:'<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
sparkles:'<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/><path d="M20 3v4"/><path d="M22 5h-4"/>',
play:'<polygon points="6 3 20 12 6 21 6 3"/>',
pause:'<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>',
'skip-back':'<polygon points="19 20 9 12 19 4 19 20"/><line x1="5" x2="5" y1="19" y2="5"/>',
'skip-forward':'<polygon points="5 4 15 12 5 20 5 4"/><line x1="19" x2="19" y1="5" y2="19"/>',
repeat:'<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
'shield-check':'<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
'shield-alert':'<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
upload:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>',
download:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
settings:'<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
search:'<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
'chevron-down':'<path d="m6 9 6 6 6-6"/>','chevron-right':'<path d="m9 18 6-6-6-6"/>','chevron-up':'<path d="m18 15-6-6-6 6"/>',
plus:'<path d="M5 12h14"/><path d="M12 5v14"/>',minus:'<path d="M5 12h14"/>',x:'<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',check:'<path d="M20 6 9 17l-5-5"/>',
'circle-check':'<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
'triangle-alert':'<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
'circle-x':'<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',
info:'<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
'map-pin':'<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
eye:'<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
video:'<path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
image:'<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
type:'<polyline points="4 7 4 4 20 4 20 7"/><line x1="9" x2="15" y1="20" y2="20"/><line x1="12" x2="12" y1="4" y2="20"/>',
'pen-tool':'<path d="M15.707 21.293a1 1 0 0 1-1.414 0l-1.586-1.586a1 1 0 0 1 0-1.414l5.586-5.586a1 1 0 0 1 1.414 0l1.586 1.586a1 1 0 0 1 0 1.414z"/><path d="m18 13-1.375-6.874a1 1 0 0 0-.746-.776L3.235 2.028a1 1 0 0 0-1.207 1.207L5.35 15.879a1 1 0 0 0 .776.746L13 18"/><path d="m2.3 2.3 7.286 7.286"/><circle cx="11" cy="11" r="2"/>',
music:'<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
wind:'<path d="M12.8 19.6A2 2 0 1 0 14 16H2"/><path d="M17.5 8a2.5 2.5 0 1 1 2 4H2"/><path d="M9.8 4.4A2 2 0 1 1 11 8H2"/>',
sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
moon:'<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
clock:'<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
cpu:'<rect width="16" height="16" x="4" y="4" rx="2"/><rect width="6" height="6" x="9" y="9" rx="1"/><path d="M15 2v2"/><path d="M15 20v2"/><path d="M2 15h2"/><path d="M2 9h2"/><path d="M20 15h2"/><path d="M20 9h2"/><path d="M9 2v2"/><path d="M9 20v2"/>',
zap:'<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
battery:'<rect width="16" height="10" x="2" y="7" rx="2" ry="2"/><line x1="22" x2="22" y1="11" y2="13"/><line x1="6" x2="6" y1="11" y2="13"/><line x1="10" x2="10" y1="11" y2="13"/>',
ruler:'<path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z"/><path d="m14.5 12.5 2-2"/><path d="m11.5 9.5 2-2"/><path d="m8.5 6.5 2-2"/><path d="m17.5 15.5 2-2"/>',
gauge:'<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
box:'<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
scan:'<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/>',
wand:'<path d="M15 4V2"/><path d="M15 16v-2"/><path d="M8 9h2"/><path d="M20 9h2"/><path d="M17.8 11.8 19 13"/><path d="M15 9h.01"/><path d="M17.8 6.2 19 5"/><path d="m3 21 9-9"/><path d="M12.2 6.2 11 5"/>',
pointer:'<path d="M14 4.1 12 6"/><path d="m5.1 8-2.9-.8"/><path d="m6 12-1.9 2"/><path d="M7.2 2.2 8 5.1"/><path d="M9.037 9.69a.498.498 0 0 1 .653-.653l11 4.5a.5.5 0 0 1-.074.949l-4.349 1.041a1 1 0 0 0-.74.739l-1.04 4.35a.5.5 0 0 1-.95.074z"/>',
users:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
bell:'<path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/>',
share:'<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" x2="15.42" y1="13.51" y2="17.49"/><line x1="15.41" x2="8.59" y1="6.51" y2="10.49"/>',
file:'<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
grid:'<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
list:'<path d="M3 12h.01"/><path d="M3 18h.01"/><path d="M3 6h.01"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M8 6h13"/>',
more:'<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
expand:'<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
rotate:'<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
diamond:'<path d="M2.7 10.3a2.41 2.41 0 0 0 0 3.41l7.59 7.59a2.41 2.41 0 0 0 3.41 0l7.59-7.59a2.41 2.41 0 0 0 0-3.41L13.7 2.71a2.41 2.41 0 0 0-3.41 0z"/>',
'arrow-right':'<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
crosshair:'<circle cx="12" cy="12" r="10"/><line x1="22" x2="18" y1="12" y2="12"/><line x1="6" x2="2" y1="12" y2="12"/><line x1="12" x2="12" y1="6" y2="2"/><line x1="12" x2="12" y1="22" y2="18"/>',
globe:'<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
loader:'<path d="M21 12a9 9 0 1 1-6.219-8.56"/>',
lock:'<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
undo:'<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/>',
columns:'<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M12 3v18"/>',
mountain:'<path d="m8 3 4 8 5-5 5 15H2L8 3z"/>',
package:'<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12"/><polyline points="3.29 7 12 12 20.71 7"/><path d="m7.5 4.27 9 5.15"/>',
film:'<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M7 3v18"/><path d="M3 7.5h4"/><path d="M3 12h18"/><path d="M3 16.5h4"/><path d="M17 3v18"/><path d="M17 7.5h4"/><path d="M17 16.5h4"/>',
table:'<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M9 3v18"/>',
activity:'<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>',
chart:'<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
route:'<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
plane:'<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>',
monitor:'<rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/>',
keyboard:'<path d="M10 8h.01"/><path d="M12 12h.01"/><path d="M14 8h.01"/><path d="M16 12h.01"/><path d="M18 8h.01"/><path d="M6 8h.01"/><path d="M7 16h10"/><path d="M8 12h.01"/><rect width="20" height="16" x="2" y="4" rx="2"/>',
cloud:'<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
refresh:'<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
palette:'<circle cx="13.5" cy="6.5" r=".5"/><circle cx="17.5" cy="10.5" r=".5"/><circle cx="8.5" cy="7.5" r=".5"/><circle cx="6.5" cy="12.5" r=".5"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>',
magnet:'<path d="m6 15-4-4 6.75-6.77a7.79 7.79 0 0 1 11 11L13 22l-4-4 6.39-6.36a2.14 2.14 0 0 0-3-3L6 15"/><path d="m5 8 4 4"/><path d="m12 15 4 4"/>',
'hard-drive':'<line x1="22" x2="2" y1="12" y2="12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><line x1="6" x2="6.01" y1="16" y2="16"/><line x1="10" x2="10.01" y1="16" y2="16"/>',
volume:'<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><path d="M16 9a5 5 0 0 1 0 6"/>',
compass:'<path d="m16.24 7.76-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265z"/><circle cx="12" cy="12" r="10"/>',
camera:'<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
circle:'<circle cx="12" cy="12" r="9"/>',
external:'<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
user:'<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
'credit-card':'<rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/>',
'git-branch':'<line x1="6" x2="6" y1="3" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
target:'<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>'
};
const ic = (n, s = 16, c = 'currentColor', sw = 2, fill = 'none') =>
  `<svg class="ic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="${fill}" stroke="${c}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${ICONS[n] || ICONS.circle}</svg>`;

// ---------- deterministic geometry ----------
const rng = (seed) => { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const WHALE = [[400,110],[390,90],[370,72],[340,58],[300,50],[260,50],[220,55],[185,60],[174,50],[162,60],[130,70],[100,78],[75,82],[55,76],[40,58],[22,34],[17,46],[27,70],[44,92],[27,113],[12,140],[23,146],[48,121],[70,108],[100,113],[140,126],[180,140],[208,150],[196,178],[176,204],[192,207],[228,172],[250,158],[300,155],[340,148],[370,138],[392,124]];
const TOWER = [[49,0],[51,0],[52,55],[64,60],[70,72],[68,88],[58,95],[56,100],[56,225],[64,245],[72,262],[28,262],[36,245],[44,225],[44,100],[42,95],[32,88],[30,72],[36,60],[48,55]];
function spline(pts, closed, seg = 6) {
  const n = pts.length, out = []; const g = (i) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) { const p0 = g(i - 1), p1 = g(i), p2 = g(i + 1), p3 = g(i + 2);
    for (let k = 0; k < seg; k++) { const t = k / seg, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((j) => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3))); } }
  if (!closed) out.push(pts[n - 1]); return out;
}
function along(P, n, closed = true) {
  const segs = []; let L = 0; const m = closed ? P.length : P.length - 1;
  for (let i = 0; i < m; i++) { const a = P[i], b = P[(i + 1) % P.length]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); segs.push([a, b, l]); L += l; }
  const out = []; let si = 0, acc = 0;
  for (let k = 0; k < n; k++) { const d = (k * L) / n; while (si < segs.length - 1 && acc + segs[si][2] < d) { acc += segs[si][2]; si++; }
    const s = segs[si], t = s[2] ? (d - acc) / s[2] : 0; out.push([s[0][0] + (s[1][0] - s[0][0]) * t, s[0][1] + (s[1][1] - s[0][1]) * t]); }
  return out;
}
const inPoly = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
function fillPts(P, step, seed = 4) {
  const r = rng(seed); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; P.forEach((p) => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
  const out = []; let row = 0;
  for (let y = y0 + step / 2; y < y1; y += step * 0.866, row++) for (let x = x0 + (row % 2 ? step / 2 : 0); x < x1; x += step) { const jx = x + (r() - 0.5) * step * 0.25, jy = y + (r() - 0.5) * step * 0.25; if (inPoly(jx, jy, P)) out.push([jx, jy]); }
  return out;
}
const heart = (n) => Array.from({ length: n }, (_, i) => { const t = (i / n) * Math.PI * 2; return [16 * Math.sin(t) ** 3 + 17, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) + 17]; });
const GLYPH = { S:['01111','10000','10000','01110','00001','00001','11110'], E:['11111','10000','10000','11110','10000','10000','11111'], O:['01110','10001','10001','10001','10001','10001','01110'], U:['10001','10001','10001','10001','10001','10001','01110'], L:['10000','10000','10000','10000','10000','10000','11111'], '2':['01110','10001','00001','00110','01000','10000','11111'], '0':['01110','10011','10101','10101','11001','10001','01110'], '6':['00110','01000','10000','11110','10001','10001','01110'], '1':['00100','01100','00100','00100','00100','00100','01110'], '5':['11111','10000','11110','00001','00001','10001','01110'], ' ':['00000','00000','00000','00000','00000','00000','00000'] };
const textPts = (str) => { const out = []; let ox = 0; for (const ch of str) { const g = GLYPH[ch] || GLYPH[' ']; for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (g[r][c] === '1') out.push([ox + c, r]); ox += 6; } return out; };

const SHAPES = {
  whale: () => ({ P: spline(WHALE, true, 5).map((p) => [p[0] / 400, p[1] / 210]), aspect: 400 / 210 }),
  tower: () => ({ P: TOWER.map((p) => [p[0] / 100, p[1] / 262]), aspect: 100 / 262 }),
  heart: () => ({ P: heart(160).map((p) => [p[0] / 34, p[1] / 30]), aspect: 34 / 30 }),
};
// ---------- color ----------
const hx = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => { const A = hx(a), B = hx(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); };

// drones as glowing divs (Figma import → ellipse frames with drop shadows)
function dotsHTML(pts, o = {}) {
  const r = o.r || 2, k = o.k || 1; let s = '';
  for (const p of pts) {
    const c = p[3] || o.c || '#e9fbff'; const rr = p[2] || r;
    s += `<i class="dr" style="left:${(p[0] - rr).toFixed(1)}px;top:${(p[1] - rr).toFixed(1)}px;width:${(rr * 2).toFixed(1)}px;height:${(rr * 2).toFixed(1)}px;background:${c};${o.noglow ? '' : `box-shadow:0 0 ${(3 * k).toFixed(1)}px ${c},0 0 ${(11 * k).toFixed(1)}px ${c}99;`}${o.op ? `opacity:${o.op};` : ''}"></i>`;
  }
  return s;
}
// formation in a box (cx,cy,w,h), outline + fill, horizontal colour gradient c1→c2
function formation(shape, o) {
  if (shape === 'text') {
    const raw = textPts(o.text || 'SEOUL'); const mx = Math.max(...raw.map((p) => p[0])), my = 6; const w = o.w, h = (w / mx) * my; const x0 = o.cx - w / 2, y0 = o.cy - h / 2;
    return dotsHTML(raw.map((p) => [x0 + (p[0] / mx) * w, y0 + (p[1] / my) * h, o.r, mix(o.c1 || '#3fe3ff', o.c2 || '#a48cff', p[0] / mx)]), o);
  }
  if (shape === 'grid') { const pts = []; const n = o.cols || 20, m = o.rows || 12; for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) pts.push([o.cx - o.w / 2 + (i / (n - 1)) * o.w, o.cy - o.h / 2 + (j / (m - 1)) * o.h, o.r, o.c1 || '#f4f7ff']); return dotsHTML(pts, o); }
  const S = SHAPES[shape](); let w = o.w, h = w / S.aspect; if (o.h && h > o.h) { h = o.h; w = h * S.aspect; }
  const x0 = o.cx - w / 2, y0 = o.cy - h / 2; const X = (p) => [x0 + p[0] * w, y0 + p[1] * h];
  const c1 = o.c1 || '#3fe3ff', c2 = o.c2 || '#a48cff';
  const fill = o.mode === 'outline' ? [] : fillPts(S.P, o.step || 0.04, o.seed || 4).map((p) => { const q = X(p); return [q[0], q[1], (o.r || 2) * (o.depth ? 0.55 + 0.6 * Math.sin(p[0] * 3.1) * Math.sin(p[1] * 2.6) ** 2 + 0.25 : 0.85), mix(c2, c1, p[0])]; });
  const out = along(S.P, o.n || 140).map((p) => { const q = X(p); return [q[0], q[1], (o.r || 2) * 1.1, o.cOut || mix('#e9fbff', c1, 0.25)]; });
  return dotsHTML(fill, { ...o, op: o.fop || 0.92 }) + dotsHTML(out, { ...o, k: (o.k || 1) * 1.2 });
}
function stars(w, h, n, seed, op = 0.55) { const r = rng(seed); let s = ''; for (let i = 0; i < n; i++) { const big = r() < 0.06; const z = big ? 2 : 1 + r() * 0.6; s += `<i class="sr" style="left:${(r() * w).toFixed(0)}px;top:${(r() ** 1.5 * h).toFixed(0)}px;width:${z.toFixed(1)}px;height:${z.toFixed(1)}px;opacity:${(op * (0.4 + r() * 0.6)).toFixed(2)}"></i>`; } return s; }
function skyline(w, y, o = {}) {
  const r = rng(o.seed || 11); let x = 0, rects = '', wins = '';
  while (x < w) { const bw = (o.minW || 14) + r() * (o.varW || 26), bh = (o.minH || 20) + r() ** 1.8 * (o.varH || 90);
    rects += `<rect x="${x.toFixed(1)}" y="${(y - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}"/>`;
    for (let wy = y - bh + 5; wy < y - 4; wy += 6) for (let wx = x + 3; wx < x + bw - 3; wx += 5) if (r() < (o.wd || 0.16)) wins += `<rect x="${wx.toFixed(1)}" y="${wy.toFixed(1)}" width="1.6" height="1.6"/>`;
    x += bw + (r() < 0.3 ? 2 + r() * 6 : 1); }
  return `<svg class="abs" style="left:0;top:0" width="${w}" height="${y + 1}" viewBox="0 0 ${w} ${y + 1}"><defs><linearGradient id="bg${o.seed || 11}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${o.top || '#121a30'}"/><stop offset="1" stop-color="#070b16"/></linearGradient></defs><g fill="url(#bg${o.seed || 11})">${rects}</g><g fill="${o.wc || '#ffc37a'}" opacity="${o.wop || 0.5}">${wins}</g></svg>`;
}
// night scene thumbnail/hero
function scene(w, h, o = {}) {
  const hz = Math.round(h * (o.horizon || 0.72)); const cx = (o.fcx ?? 0.5) * w, cy = (o.fcy ?? 0.42) * h;
  let s = `<div class="scene" style="width:${w}px;height:${h}px;${o.style || ''}">`;
  s += `<div class="abs" style="inset:0;background:radial-gradient(60% 70% at 75% 0%, rgba(125,92,255,.32), transparent 70%),radial-gradient(40% 50% at 20% 10%, rgba(63,227,255,.12), transparent 70%)"></div>`;
  s += stars(w, hz, Math.round((w * h) / 700), o.seed || 5);
  if (o.tower) { const tx = o.tower * w, ts = h * 0.0011 * (o.towerS || 1); s += `<svg class="abs" style="left:0;top:0" width="${w}" height="${hz}"><path d="M ${tx - 120 * ts * 3} ${hz} Q ${tx} ${hz - 90 * ts * 1.6} ${tx + 120 * ts * 3} ${hz} Z" fill="#0b1226"/><polygon fill="#0e1830" points="${TOWER.map((p) => `${(tx + (p[0] - 50) * ts).toFixed(1)},${(hz - 262 * ts - 50 * ts + p[1] * ts).toFixed(1)}`).join(' ')}"/></svg><i class="dr" style="left:${tx - 2}px;top:${hz - 262 * ts - 50 * ts + 68 * ts}px;width:4px;height:4px;background:#ff5d73;box-shadow:0 0 6px #ff5d73"></i>`; }
  s += skyline(w, hz, { seed: (o.seed || 5) + 3, minH: h * 0.03, varH: h * (o.cityH || 0.16), minW: Math.max(6, w / 90), varW: Math.max(10, w / 40) });
  s += `<div class="abs" style="left:0;top:${hz}px;width:${w}px;height:${h - hz}px;background:linear-gradient(180deg,rgba(20,90,134,.55),#0b2c48 25%,#04060d)"></div><div class="abs" style="left:0;top:${hz}px;width:${w}px;height:1px;background:rgba(138,240,255,.25)"></div>`;
  if (o.shape) {
    const fw = o.fw || w * 0.42;
    s += `<div class="abs" style="left:${cx - fw * 0.4}px;top:${hz + 1}px;width:${fw * 0.8}px;height:${(h - hz) * 0.85}px;background:radial-gradient(50% 60% at 50% 0%, ${o.c1 || '#3fe3ff'}44, transparent 75%)"></div>`;
    s += formation(o.shape, { cx, cy, w: fw, h: hz * 0.72, r: o.r || Math.max(1, w / 260), n: o.n, step: o.step, text: o.text, c1: o.c1, c2: o.c2, k: o.k || Math.max(0.5, w / 700) });
  }
  return s + (o.inner || '') + '</div>';
}

// ---------- widgets ----------
const btn = (label, v = 'secondary', sz = 'm', icon = null, extra = '') => `<span class="btn ${v} ${sz}" ${extra}>${icon ? ic(icon, sz === 's' ? 14 : 16) : ''}${label ? `<span>${label}</span>` : ''}</span>`;
const ibtn = (n, cls = '', s = 16) => `<span class="ibtn ${cls}">${ic(n, s)}</span>`;
const badge = (tone, label) => `<span class="badge ${tone}"><i></i>${label}</span>`;
const kbd = (k) => `<span class="kbd">${k}</span>`;
const seg = (labels, a = 0, cls = '') => `<span class="seg ${cls}">${labels.map((l, i) => `<span class="${i === a ? 'on' : ''}">${l}</span>`).join('')}</span>`;
const toggle = (on = true) => `<span class="tgl ${on ? 'on' : ''}"><i></i></span>`;
const slider = (pct, val, o = {}) => `<span class="sld ${o.drag ? 'drag' : ''}" style="width:${o.w || 180}px"><span class="tr"></span><span class="fl" style="width:${pct}%"></span><span class="th" style="left:${pct}%"></span>${o.drag ? `<span class="bub" style="left:${pct}%">${val}</span>` : ''}</span>${o.drag ? '' : `<span class="mono t11 c2" style="min-width:${o.vw || 44}px;text-align:right">${val}</span>`}`;
const nf = (pre, val, unit, w = 136, cls = '') => `<span class="nf ${cls}" style="width:${w}px">${pre ? `<span class="t11 c3 pre">${pre}</span>` : ''}<span class="mono v">${val}</span>${unit ? `<span class="${/[^ -]/.test(unit) && !/[°²]/.test(unit) ? '' : 'mono '}t11 c3">${unit}</span>` : ''}</span>`;
const irow = (label, ctrl, cls = '') => `<div class="irow ${cls}"><span class="lab">${label}</span><span class="ctl">${ctrl}</span></div>`;
const isec = (title, body, o = {}) => `<div class="isec ${o.cls || ''}"><div class="ihead">${ic(o.collapsed ? 'chevron-right' : 'chevron-down', 14, 'var(--color-text-tertiary)')}<span>${title}</span>${o.right || ''}</div>${o.collapsed ? '' : `<div class="ibody">${body}</div>`}</div>`;
function spark(vals, w, h, c, o = {}) {
  const mn = Math.min(...vals), mx = Math.max(...vals); const pts = vals.map((v, i) => [(i * w) / (vals.length - 1), h - 3 - ((v - mn) / (mx - mn || 1)) * (h - 6)]);
  const d = 'M ' + pts.map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' L ');
  const id = 'sg' + Math.random().toString(36).slice(2, 7); const l = pts[pts.length - 1];
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="overflow:visible"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity=".3"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient></defs><path d="${d} L ${w} ${h} L 0 ${h} Z" fill="url(#${id})"/><path d="${d}" fill="none" stroke="${c}" stroke-width="1.5" stroke-linejoin="round"/>${o.limit != null ? `<line x1="0" x2="${w}" y1="${o.limit}" y2="${o.limit}" stroke="${c}" stroke-dasharray="2 3" opacity=".6"/>` : ''}<circle cx="${l[0]}" cy="${l[1]}" r="2.5" fill="${c}"/></svg>`;
}
const metric = (label, val, unit, limit, tone, vals, o = {}) => `<div class="metric ${tone}" style="${o.w ? `width:${o.w}px` : ''}"><div class="row g6"><span class="t12 c2 m grow">${label}</span><i class="sdot ${tone}"></i></div><div class="row g4 base"><span class="mono val">${val}</span><span class="mono t13 c3">${unit}</span></div><span class="t11 lim">${limit}</span>${spark(vals, o.sw || 180, 28, { safe: '#3de0a0', warn: '#ffb547', danger: '#ff5d73', neutral: '#8a97b8' }[tone])}</div>`;
const pin = (x, y, n) => `<span class="pin" style="left:${x}px;top:${y}px">${n}</span>`;

// ---------- shell ----------
const STEPS = [['생성', 'Create'], ['편대', 'Formation'], ['안무', 'Timeline'], ['시뮬레이션', 'Simulate'], ['안전', 'Safety'], ['내보내기', 'Export']];
function titlebar(stage) {
  const ai = STEPS.findIndex((s) => s[1] === stage); const proj = ai >= 0;
  let s = `<div class="tb"><div class="row g14" style="padding-left:16px;height:40px"><span class="row g8"><i class="tl" style="background:#ff5f57"></i><i class="tl" style="background:#febc2e"></i><i class="tl" style="background:#28c840"></i></span>
  <span class="row g8" style="padding-left:8px"><span class="logo"><svg width="20" height="20"><path d="M5 14 L10 5 L15 13" stroke="#ffffffb3" fill="none"/><circle cx="5" cy="14" r="1.6" fill="#fff"/><circle cx="10" cy="5" r="1.8" fill="#fff"/><circle cx="15" cy="13" r="1.6" fill="#fff"/></svg></span><span class="brand">Aerolume <b>Studio</b></span></span>`;
  if (stage !== 'Onboarding') {
    s += `<span class="t13 cd">/</span>`;
    if (stage === 'Home') s += `<span class="row g6 t13 m">김가람의 워크스페이스 <span class="pro">PRO</span></span>`;
    else if (stage === 'Settings') s += `<span class="t13 m">설정</span>`;
    else s += `<span class="row g6 t13 m">한강 여름 불꽃 2026 ${ic('chevron-down', 12, 'var(--color-text-tertiary)')}</span><span class="row t11 c3" title="v12 · 저장됨">${ic('cloud', 13)}</span>`;
  }
  s += `</div>`;
  if (proj) {
    s += `<div class="stepper">` + STEPS.map((st, i) => `${i ? `<i class="conn ${i <= ai ? 'done' : ''}"></i>` : ''}<span class="step ${i === ai ? 'on' : i < ai ? 'done' : ''}"><span class="idx">${i < ai ? ic('check', 10, '#3de0a0', 3) : i + 1}</span>${st[0]}</span>`).join('') + `</div>`;
  }
  s += `<div class="row g10 tbr">`;
  if (stage === 'Onboarding') s += btn('도움말', 'ghost', 's', 'info');
  else {
    s += `<span class="search ${proj ? 'compact' : ''}">${ic('search', 14)}<span class="grow">${proj ? '검색' : '검색 또는 명령'}</span>${kbd('⌘K')}</span>`;
    if (!proj) s += `<span class="gpu"><i></i>RTX 4070 · WebGPU</span>`;
    s += `<span class="avs"><i style="background:linear-gradient(135deg,#3fe3ff,#1f2c4a)">GR</i><i style="background:linear-gradient(135deg,#a48cff,#1f2c4a)">JH</i></span>`;
    if (proj) s += btn('공유', 'secondary', 's', 'share');
  }
  return s + `</div></div>`;
}
function rail(active) {
  const it = (k, n) => `<span class="rv ${active === k ? 'on' : ''}">${ic(n, 20)}</span>`;
  return `<div class="rail">${it('Home', 'home')}${it('Studio', 'sparkles')}${it('Library', 'layers')}${it('Venues', 'map-pin')}<span class="grow"></span><span class="rv" style="position:relative">${ic('bell', 20)}<i class="unread"></i></span>${it('Settings', 'settings')}<span class="acct">GR</span></div>`;
}
function statusbar(o = {}) {
  const st = o.status || ['준비됨', 'safe'];
  return `<div class="stbar"><span class="row g6"><i class="sdot ${st[1]}"></i><span class="t11 m" style="color:var(--color-${st[1] === 'safe' ? 'green-300' : st[1] === 'warn' ? 'amber-300' : st[1] === 'danger' ? 'red-300' : 'violet-300'})">${st[0]}</span></span>
  <span class="sbi">${ic('sparkles', 12)}드론 500</span><span class="sbi">${ic('clock', 12)}03:20.0</span><span class="sbi">${ic('map-pin', 12)}${o.venue || '노들섬'}</span><span class="sbi">${ic('ruler', 12)}최소 간격 ${o.sep || '2.41 m'}</span>
  <span class="grow"></span><span class="sbi">${ic('cpu', 12)}GPU ${o.gpu || '38%'}</span><span class="sbi">${ic('hard-drive', 12)}VRAM 3.1 / 8 GB</span><span class="sbi">${ic('activity', 12)}60 fps</span><span class="sbi cd">v2.0.0</span></div>`;
}
// window: id, stage, rail active, body html (positioned in 1384×832 body unless o.full)
function win(stage, railActive, body, o = {}) {
  return `<div class="win">${titlebar(stage)}${railActive ? rail(railActive) : ''}<div class="body ${railActive ? '' : 'full'}">${body}</div>${o.nostatus ? '' : statusbar(o.sb || {})}${o.over || ''}</div>`;
}
