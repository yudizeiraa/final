const firebaseConfig = window.ALTAB_FIREBASE_CONFIG || {};

const $ = (id) => document.getElementById(id);
const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (char) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const initials = (name = '?') => String(name).trim().split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase() || '?';
const usernameClean = (value) => String(value || '').trim().replace(/^@/, '').toLowerCase();
const timeLabel = (value) => {
  const date = value?.toDate ? value.toDate() : (value ? new Date(value) : new Date());
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
};
const dateKey = (value) => {
  const date = value?.toDate ? value.toDate() : new Date(value || Date.now());
  return date.toLocaleDateString('pt-BR');
};
const FIREBASE_CONFIGURED = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);
const DEMO_KEY = 'altab_demo_state_v1';

let fb = null;
let auth = null;
let db = null;
let storage = null;
let currentUser = null;
let currentProfile = null;
let activeChat = null;
let chats = [];
let contacts = [];
let messages = [];
let unsubs = [];
let messagesUnsub = null;
let isSignup = false;
let demoMode = !FIREBASE_CONFIGURED;
let viewOnceEnabled = false;
let recorder = null;
let recorderStream = null;
let mediaChunks = [];
let singleViewSession = null;
let demoState = null;
const profileCache = new Map();

function loadDemoState() {
  try {
    demoState = JSON.parse(localStorage.getItem(DEMO_KEY) || 'null') || { users: [], contacts: {}, chats: [], messages: {} };
  } catch {
    demoState = { users: [], contacts: {}, chats: [], messages: {} };
  }
  demoState.users ||= [];
  demoState.contacts ||= {};
  demoState.chats ||= [];
  demoState.messages ||= {};
}
function saveDemoState() { localStorage.setItem(DEMO_KEY, JSON.stringify(demoState)); }
function showToast(message, error = false) {
  const toast = document.createElement('div');
  toast.className = `toast${error ? ' error' : ''}`;
  toast.textContent = message;
  $('toastContainer').append(toast);
  setTimeout(() => toast.remove(), 3400);
}
function openModal(id) { $(id).classList.remove('hidden'); }
function closeModal(id) { $(id).classList.add('hidden'); }
function updateConnection() {
  const pill = $('connectionStatus');
  if (demoMode) {
    pill.classList.remove('online');
    pill.lastElementChild.textContent = 'Modo demonstração';
    $('authModeNote').textContent = 'Demonstração local — os dados ficam somente neste aparelho.';
  } else {
    pill.classList.add('online');
    pill.lastElementChild.textContent = 'Conectado ao Firebase';
    $('authModeNote').textContent = 'Modo online — suas conversas são sincronizadas pela nuvem.';
  }
}
function setAuthMode(signup) {
  isSignup = signup;
  $('authTitle').innerHTML = signup ? 'Crie seu espaço<br>no Altab.' : 'Seu mundo<br>em conversas.';
  $('authDescription').textContent = signup ? 'Escolha seu nome de usuário para começar.' : 'Entre com seu usuário para acessar suas mensagens.';
  $('authSubmit').innerHTML = signup ? 'Criar minha conta <span>↗</span>' : 'Entrar <span>↗</span>';
  $('authSwitchText').textContent = signup ? 'Já tem uma conta?' : 'Ainda não tem uma conta?';
  $('authSwitchButton').textContent = signup ? 'Entrar' : 'Criar conta';
  $('displayNameGroup').classList.toggle('hidden', !signup);
  $('authError').textContent = '';
}
function showAuth() {
  $('authModal').classList.remove('hidden');
  $('authClose').classList.add('hidden');
  $('passwordGroup')?.classList.toggle('hidden', demoMode);
  $('authPassword').required = !demoMode;
  $('authPassword').value = '';
  $('authUsername').value = '';
  $('displayNameInput').value = '';
  setAuthMode(false);
}
function getDemoUserByUsername(username) { return demoState.users.find(user => user.username === username); }
function createDemoUser(username, displayName) {
  const user = { uid: `local_${crypto.randomUUID()}`, username, displayName: displayName.trim() || username, photoURL: '', createdAt: Date.now() };
  demoState.users.push(user);
  demoState.contacts[user.uid] = [];
  saveDemoState();
  return user;
}
async function initializeFirebase() {
  const [appMod, authMod, firestoreMod, storageMod] = await Promise.all([
    import('https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js'),
    import('https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js'),
    import('https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js'),
    import('https://www.gstatic.com/firebasejs/13.4.0/firebase-storage.js')
  ]);
  fb = { ...authMod, ...firestoreMod, ...storageMod, initializeApp: appMod.initializeApp };
  const app = appMod.initializeApp(firebaseConfig);
  auth = authMod.getAuth(app);
  db = firestoreMod.getFirestore(app);
  storage = storageMod.getStorage(app);
}
function cleanListeners() {
  unsubs.forEach(unsub => { try { unsub(); } catch {} });
  unsubs = [];
  if (messagesUnsub) { try { messagesUnsub(); } catch {} messagesUnsub = null; }
}
function setAvatarElement(element, profile, fallbackName = '') {
  if (!element) return;
  const photoURL = profile?.photoURL || profile?.avatarUrl || '';
  if (photoURL) {
    element.innerHTML = `<img src="${escapeHtml(photoURL)}" alt="Foto de perfil" loading="lazy">`;
    element.classList.add('has-photo');
  } else {
    element.textContent = initials(fallbackName || profile?.displayName || profile?.username || '?');
    element.classList.remove('has-photo');
  }
}
function avatarMarkup(profile, className = 'avatar', fallbackName = '') {
  const photoURL = profile?.photoURL || profile?.avatarUrl || '';
  const content = photoURL
    ? `<img src="${escapeHtml(photoURL)}" alt="Foto de perfil" loading="lazy">`
    : escapeHtml(initials(fallbackName || profile?.displayName || profile?.username || '?'));
  return `<div class="${escapeHtml(className)}${photoURL ? ' has-photo' : ''}">${content}</div>`;
}
function setCurrentProfile(profile) {
  currentProfile = profile;
  profileCache.set(profile.uid || currentUser?.uid, profile);
  $('myName').textContent = profile.displayName || profile.username;
  $('myUsername').textContent = `@${profile.username}`;
  setAvatarElement($('myAvatar'), profile);
  $('profileName').textContent = profile.displayName || profile.username;
  $('profileUsername').textContent = `@${profile.username}`;
  setAvatarElement($('profileAvatar'), profile);
  $('removeProfilePhotoButton').classList.toggle('hidden', !profile.photoURL);
  $('profileModeDescription').textContent = demoMode
    ? 'Modo demonstração: contas e conversas ficam salvas somente neste aparelho.'
    : 'Modo online: sua conta e mensagens são sincronizadas pela nuvem.';
}
async function enterApp(user, profile) {
  cleanListeners();
  currentUser = user;
  setCurrentProfile(profile);
  $('authModal').classList.add('hidden');
  $('welcomeScreen').classList.remove('hidden');
  $('chatScreen').classList.add('hidden');
  activeChat = null;
  messages = [];
  updateConnection();
  if (demoMode) loadDemoData();
  else loadOnlineData();
  renderChatList();
}
function loadDemoData() {
  contacts = (demoState.contacts[currentUser.uid] || []).map(uid => demoState.users.find(user => user.uid === uid)).filter(Boolean);
  chats = demoState.chats.filter(chat => chat.members.includes(currentUser.uid) && !(chat.hiddenFor || []).includes(currentUser.uid));
  chats = chats.map(chat => ({
    ...chat,
    membersData: (chat.membersData || []).map(member => {
      const savedProfile = demoState.users.find(user => user.uid === member.uid);
      return savedProfile ? { ...member, ...savedProfile } : member;
    })
  }));
  renderChatList();
}
function loadOnlineData() {
  const contactsRef = fb.collection(db, 'users', currentUser.uid, 'contacts');
  const stopContacts = fb.onSnapshot(contactsRef, snapshot => {
    contacts = snapshot.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() }));
    renderChatList();
    void refreshContactProfiles();
    if (!$('groupModal').classList.contains('hidden')) renderGroupContactOptions();
  }, err => showToast(`Erro ao carregar contatos: ${err.message}`, true));
  const chatsQuery = fb.query(fb.collection(db, 'chats'), fb.where('members', 'array-contains', currentUser.uid));
  const stopChats = fb.onSnapshot(chatsQuery, snapshot => {
    chats = snapshot.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() }))
      .filter(chat => !(chat.hiddenFor || []).includes(currentUser.uid))
      .sort((a, b) => timestamp(b.lastMessageAt) - timestamp(a.lastMessageAt));
    renderChatList();
    if (activeChat) {
      const latest = chats.find(chat => chat.id === activeChat.id);
      if (!latest) { activeChat = null; showWelcome(); }
      else activeChat = latest;
    }
    void refreshChatMemberProfiles();
  }, err => showToast(`Erro ao sincronizar conversas: ${err.message}`, true));
  unsubs.push(stopContacts, stopChats);
}
function timestamp(value) { return value?.toMillis ? value.toMillis() : (value ? new Date(value).getTime() : 0); }
function peerFor(chat) { return (chat.membersData || []).find(member => member.uid !== currentUser.uid) || {}; }
async function refreshContactProfiles() {
  if (demoMode || !currentUser || !contacts.length) return;
  const uid = currentUser.uid;
  const refreshed = await Promise.all(contacts.map(async contact => {
    const contactUid = contact.uid || contact.id;
    try {
      const snap = await fb.getDoc(fb.doc(db, 'users', contactUid));
      return snap.exists() ? { ...contact, ...snap.data(), uid: contactUid } : contact;
    } catch { return contact; }
  }));
  if (currentUser?.uid !== uid) return;
  contacts = refreshed;
  if (!$('groupModal').classList.contains('hidden')) renderGroupContactOptions();
}
async function refreshChatMemberProfiles() {
  if (demoMode || !currentUser || !chats.length) return;
  const uid = currentUser.uid;
  const memberIds = [...new Set(chats.flatMap(chat => (chat.membersData || []).map(member => member.uid)).filter(Boolean))];
  await Promise.all(memberIds.map(async memberUid => {
    if (memberUid === uid && currentProfile) { profileCache.set(uid, currentProfile); return; }
    try {
      const snap = await fb.getDoc(fb.doc(db, 'users', memberUid));
      if (snap.exists()) profileCache.set(memberUid, { uid: memberUid, ...snap.data() });
    } catch { /* Mantém os dados de perfil salvos na conversa. */ }
  }));
  if (currentUser?.uid !== uid) return;
  chats = chats.map(chat => ({
    ...chat,
    membersData: (chat.membersData || []).map(member => ({ ...member, ...(profileCache.get(member.uid) || {}) }))
  }));
  if (activeChat) activeChat = chats.find(chat => chat.id === activeChat.id) || activeChat;
  renderChatList();
  if (activeChat) {
    updateChatHeader();
    renderMessages();
  }
}
function updateChatHeader() {
  if (!activeChat) return;
  $('activeChatName').textContent = chatTitle(activeChat);
  $('activeChatSubtitle').textContent = chatSubtitle(activeChat);
  setAvatarElement($('activeAvatar'), activeChat.type === 'group' ? null : peerFor(activeChat), chatTitle(activeChat));
}
function chatTitle(chat) { return chat.type === 'group' ? chat.title : (peerFor(chat).displayName || peerFor(chat).username || 'Contato'); }
function chatSubtitle(chat) {
  if (chat.type === 'group') return `${chat.members.length} participantes`;
  const peer = peerFor(chat);
  return peer.username ? `@${peer.username}` : 'mensagem privada';
}
function previewText(chat) {
  const raw = chat.lastMessage || '';
  return raw || (chat.type === 'group' ? 'Grupo criado' : 'Comece uma conversa');
}
function renderChatList() {
  const query = $('searchChats').value.trim().toLowerCase();
  const filtered = chats.filter(chat => `${chatTitle(chat)} ${chatSubtitle(chat)} ${previewText(chat)}`.toLowerCase().includes(query));
  $('chatCount').textContent = String(chats.length);
  if (!filtered.length) {
    $('chatList').innerHTML = `<div class="empty-sidebar"><div class="empty-icon">✦</div><strong>${query ? 'Nada encontrado' : 'Seu espaço está vazio'}</strong><span>${query ? 'Tente outro nome.' : 'Adicione alguém para começar.'}</span></div>`;
    return;
  }
  $('chatList').innerHTML = filtered.map(chat => {
    const title = chatTitle(chat);
    const avatarProfile = chat.type === 'group' ? null : peerFor(chat);
    const preview = chat.lastMessageType === 'image' ? '▧ Foto' : chat.lastMessageType === 'video' ? '▷ Vídeo' : chat.lastMessageType === 'audio' ? '♫ Áudio' : previewText(chat);
    return `<div class="chat-item ${activeChat?.id === chat.id ? 'active' : ''}" data-chat-id="${escapeHtml(chat.id)}">
      ${avatarMarkup(avatarProfile, 'avatar', title)}
      <div class="chat-item-copy"><div class="chat-item-top"><strong>${escapeHtml(title)}</strong><span class="chat-time">${escapeHtml(timeLabel(chat.lastMessageAt || chat.createdAt))}</span></div><span class="chat-last">${escapeHtml(preview)}</span></div>
    </div>`;
  }).join('');
  $('chatList').querySelectorAll('.chat-item').forEach(item => item.addEventListener('click', () => openChat(item.dataset.chatId)));
}
function showWelcome() {
  activeChat = null;
  $('chatScreen').classList.add('hidden');
  $('welcomeScreen').classList.remove('hidden');
  renderChatList();
  if (messagesUnsub) { messagesUnsub(); messagesUnsub = null; }
}
function openChat(chatId) {
  const chat = chats.find(item => item.id === chatId) || demoState?.chats.find(item => item.id === chatId);
  if (!chat) return;
  activeChat = chat;
  $('welcomeScreen').classList.add('hidden');
  $('chatScreen').classList.remove('hidden');
  updateChatHeader();
  renderChatList();
  if (messagesUnsub) { messagesUnsub(); messagesUnsub = null; }
  if (demoMode) {
    messages = demoState.messages[chat.id] || [];
    renderMessages();
  } else {
    const msgQuery = fb.query(fb.collection(db, 'chats', chat.id, 'messages'), fb.orderBy('createdAt', 'asc'), fb.limit(300));
    messagesUnsub = fb.onSnapshot(msgQuery, snapshot => {
      messages = snapshot.docs.map(docSnap => ({ id: docSnap.id, ...docSnap.data() }));
      renderMessages();
    }, err => showToast(`Erro ao carregar mensagens: ${err.message}`, true));
  }
}
function renderMessages() {
  const area = $('messageArea');
  if (!messages.length) {
    area.innerHTML = `<div class="date-divider"><span>HOJE</span></div><div class="message-empty"><div class="message-empty-icon">✧</div><strong>É o começo de algo bom.</strong><span>Envie a primeira mensagem.</span></div>`;
    return;
  }
  let currentDate = '';
  const pieces = [];
  for (const msg of messages) {
    const key = dateKey(msg.createdAt);
    if (key !== currentDate) {
      currentDate = key;
      pieces.push(`<div class="date-divider"><span>${escapeHtml(key.toUpperCase())}</span></div>`);
    }
    const mine = msg.senderId === currentUser.uid;
    const sender = msg.senderName || msg.senderUsername || 'Contato';
    const viewed = (msg.viewedBy || []).includes(currentUser.uid);
    let content = '';
    if (msg.singleView) {
      if (mine) {
        content = `<div class="message-bubble single-view-bubble"><span class="single-view-symbol">◉</span><span>Visualização única enviada</span></div>`;
      } else if (viewed) {
        content = `<div class="message-bubble single-view-bubble"><span class="single-view-symbol">✓</span><span>Mensagem já visualizada</span></div>`;
      } else {
        content = `<div class="message-bubble single-view-bubble"><span class="single-view-symbol">◉</span><span>Mensagem de visualização única</span><button data-open-once="${escapeHtml(msg.id)}">Abrir</button></div>`;
      }
    } else {
      content = renderMessageContent(msg);
    }
    const author = activeChat?.type === 'group' && !mine ? `<div class="message-author">${escapeHtml(sender)}</div>` : '';
    const senderProfile = activeChat?.membersData?.find(member => member.uid === msg.senderId) || { displayName: sender };
    const senderAvatar = mine ? '' : avatarMarkup(senderProfile, 'avatar mini-avatar', sender);
    pieces.push(`<div class="message-row ${mine ? 'mine' : ''}">${senderAvatar}<div class="message-stack">${author}${content}<div class="message-meta">${escapeHtml(timeLabel(msg.createdAt))}${mine ? ' · enviado' : ''}</div></div></div>`);
  }
  area.innerHTML = pieces.join('');
  area.querySelectorAll('[data-open-once]').forEach(button => button.addEventListener('click', () => openSingleView(button.dataset.openOnce)));
  area.scrollTop = area.scrollHeight;
}
function renderMessageContent(msg) {
  if (msg.type === 'image') return `<div class="message-bubble"><img class="message-media" src="${escapeHtml(msg.mediaUrl || '')}" alt="Imagem enviada"></div>`;
  if (msg.type === 'video') return `<div class="message-bubble"><video class="message-media message-video" src="${escapeHtml(msg.mediaUrl || '')}" controls preload="metadata"></video></div>`;
  if (msg.type === 'audio') return `<div class="message-bubble"><audio class="message-audio" src="${escapeHtml(msg.mediaUrl || '')}" controls preload="metadata"></audio></div>`;
  return `<div class="message-bubble">${escapeHtml(msg.text || '')}</div>`;
}
async function openSingleView(messageId) {
  const msg = messages.find(item => item.id === messageId);
  if (!msg || msg.senderId === currentUser.uid || (msg.viewedBy || []).includes(currentUser.uid)) return;
  try {
    if (demoMode) {
      msg.viewedBy = [...(msg.viewedBy || []), currentUser.uid];
      demoState.messages[activeChat.id] = messages;
      saveDemoState();
    } else {
      await fb.updateDoc(fb.doc(db, 'chats', activeChat.id, 'messages', messageId), { viewedBy: fb.arrayUnion(currentUser.uid) });
      msg.viewedBy = [...(msg.viewedBy || []), currentUser.uid];
    }
    singleViewSession = msg;
    const container = $('viewOnceContent');
    if (msg.type === 'image') container.innerHTML = `<img src="${escapeHtml(msg.mediaUrl || '')}" alt="Imagem de visualização única">`;
    else if (msg.type === 'video') container.innerHTML = `<video src="${escapeHtml(msg.mediaUrl || '')}" controls autoplay></video>`;
    else if (msg.type === 'audio') container.innerHTML = `<audio src="${escapeHtml(msg.mediaUrl || '')}" controls autoplay></audio>`;
    else container.textContent = msg.text || '';
    openModal('viewOnceModal');
    renderMessages();
  } catch (error) { showToast(`Não foi possível abrir: ${error.message}`, true); }
}
async function sendMessage({ type = 'text', text = '', file = null } = {}) {
  if (!activeChat) return;
  const cleanText = text.trim();
  if (type === 'text' && !cleanText) return;
  const singleView = viewOnceEnabled;
  let mediaUrl = '';
  let mediaName = '';
  if (file) {
    try {
      mediaName = file.name || 'arquivo';
      if (demoMode) {
        if (file.size > 2 * 1024 * 1024) { showToast('No modo demonstração, arquivos têm limite de 2 MB.', true); return; }
        mediaUrl = await fileToDataUrl(file);
      } else {
        if (file.size >= 50 * 1024 * 1024) { showToast('O limite de envio é 50 MB.', true); return; }
        const safeName = (file.name || 'midia').replace(/[^\w.\-]/g, '_');
        const path = `chats/${activeChat.id}/${currentUser.uid}/${crypto.randomUUID()}-${safeName}`;
        const uploadRef = fb.ref(storage, path);
        const uploaded = await fb.uploadBytes(uploadRef, file, { contentType: file.type || 'application/octet-stream' });
        mediaUrl = await fb.getDownloadURL(uploaded.ref);
      }
    } catch (error) {
      showToast(`Falha ao carregar mídia: ${error.message}`, true);
      return;
    }
  }
  const chatMessage = {
    senderId: currentUser.uid,
    senderName: currentProfile.displayName || currentProfile.username,
    senderUsername: currentProfile.username,
    type,
    text: cleanText,
    mediaUrl,
    mediaName,
    singleView,
    viewedBy: [currentUser.uid],
    createdAt: demoMode ? Date.now() : fb.serverTimestamp()
  };
  try {
    if (demoMode) {
      const saved = { ...chatMessage, id: crypto.randomUUID(), createdAt: Date.now() };
      demoState.messages[activeChat.id] ||= [];
      demoState.messages[activeChat.id].push(saved);
      const chat = demoState.chats.find(item => item.id === activeChat.id);
      if (chat) {
        chat.lastMessage = singleView ? '◉ Visualização única' : (type === 'text' ? cleanText : type === 'image' ? '▧ Foto' : type === 'video' ? '▷ Vídeo' : '♫ Áudio');
        chat.lastMessageType = type;
        chat.lastMessageAt = Date.now();
        chat.hiddenFor = [];
      }
      saveDemoState();
      chats = demoState.chats.filter(item => item.members.includes(currentUser.uid) && !(item.hiddenFor || []).includes(currentUser.uid));
      messages = demoState.messages[activeChat.id];
      activeChat = demoState.chats.find(item => item.id === activeChat.id);
      renderMessages();
      renderChatList();
    } else {
      await fb.addDoc(fb.collection(db, 'chats', activeChat.id, 'messages'), chatMessage);
      await fb.updateDoc(fb.doc(db, 'chats', activeChat.id), {
        lastMessage: singleView ? '◉ Visualização única' : (type === 'text' ? cleanText : type === 'image' ? '▧ Foto' : type === 'video' ? '▷ Vídeo' : '♫ Áudio'),
        lastMessageType: type,
        lastMessageAt: fb.serverTimestamp(),
        hiddenFor: []
      });
    }
    $('messageInput').value = '';
    $('mediaInput').value = '';
    viewOnceEnabled = false;
    $('viewOnceToggle').classList.remove('active');
    $('viewOnceToggle').setAttribute('aria-pressed', 'false');
  } catch (error) { showToast(`Falha ao enviar: ${error.message}`, true); }
}
function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    reader.readAsDataURL(file);
  });
}
function mediaType(file) {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('audio/')) return 'audio';
  return null;
}
function dmId(uid1, uid2) { return `dm_${[uid1, uid2].sort().join('_')}`; }
async function startDirectChat(contact) {
  const id = dmId(currentUser.uid, contact.uid || contact.id);
  const peer = { uid: contact.uid || contact.id, username: contact.username, displayName: contact.displayName || contact.username, photoURL: contact.photoURL || '' };
  const me = { uid: currentUser.uid, username: currentProfile.username, displayName: currentProfile.displayName, photoURL: currentProfile.photoURL || '' };
  if (demoMode) {
    let chat = demoState.chats.find(item => item.id === id);
    if (!chat) {
      chat = { id, type: 'dm', members: [me.uid, peer.uid], membersData: [me, peer], createdAt: Date.now(), lastMessageAt: Date.now(), lastMessage: '', hiddenFor: [] };
      demoState.chats.push(chat);
      demoState.messages[id] = [];
      saveDemoState();
    } else { chat.hiddenFor = (chat.hiddenFor || []).filter(uid => uid !== currentUser.uid); saveDemoState(); }
    chats = demoState.chats.filter(item => item.members.includes(currentUser.uid) && !(item.hiddenFor || []).includes(currentUser.uid));
    openChat(id);
    renderChatList();
  } else {
    const chatRef = fb.doc(db, 'chats', id);
    const existing = await fb.getDoc(chatRef);
    if (!existing.exists()) {
      const newChat = { type: 'dm', members: [me.uid, peer.uid], membersData: [me, peer], createdBy: currentUser.uid, createdAt: new Date(), lastMessageAt: new Date(), lastMessage: '', hiddenFor: [] };
      await fb.setDoc(chatRef, { ...newChat, createdAt: fb.serverTimestamp(), lastMessageAt: fb.serverTimestamp() });
      chats = [{ id, ...newChat }, ...chats.filter(item => item.id !== id)];
    } else {
      await fb.updateDoc(chatRef, { hiddenFor: fb.arrayRemove(currentUser.uid) });
      chats = [{ id, ...existing.data(), hiddenFor: (existing.data().hiddenFor || []).filter(uid => uid !== currentUser.uid) }, ...chats.filter(item => item.id !== id)];
    }
    openChat(id);
  }
}
async function addContact(username) {
  const clean = usernameClean(username);
  if (!/^[a-z0-9_.]{3,20}$/.test(clean)) throw new Error('Use de 3 a 20 caracteres: letras, números, ponto ou _.');
  if (clean === currentProfile.username) throw new Error('Você não pode adicionar seu próprio usuário.');
  if (demoMode) {
    const profile = getDemoUserByUsername(clean);
    if (!profile) throw new Error('Esse usuário não foi encontrado neste aparelho. No modo demonstração, os dois perfis precisam estar cadastrados neste aparelho.');
    const list = demoState.contacts[currentUser.uid] ||= [];
    if (list.includes(profile.uid)) throw new Error('Esse contato já está na sua lista.');
    list.push(profile.uid);
    saveDemoState();
    loadDemoData();
    return profile;
  }
  const usernameDoc = await fb.getDoc(fb.doc(db, 'usernames', clean));
  if (!usernameDoc.exists()) throw new Error('Não encontramos esse nome de usuário.');
  const uid = usernameDoc.data().uid;
  if (uid === currentUser.uid) throw new Error('Você não pode adicionar seu próprio usuário.');
  const profileSnap = await fb.getDoc(fb.doc(db, 'users', uid));
  if (!profileSnap.exists()) throw new Error('Perfil não encontrado.');
  const profile = { uid, ...profileSnap.data() };
  await fb.setDoc(fb.doc(db, 'users', currentUser.uid, 'contacts', uid), {
    uid, username: profile.username, displayName: profile.displayName || profile.username, photoURL: profile.photoURL || '', addedAt: fb.serverTimestamp()
  });
  return profile;
}
function renderGroupContactOptions() {
  if (!contacts.length) {
    $('groupContactList').innerHTML = '<div class="no-contacts">Adicione contatos antes de criar um grupo.</div>';
    return;
  }
  $('groupContactList').innerHTML = contacts.map(contact => `<label class="group-contact-option"><input type="checkbox" value="${escapeHtml(contact.uid || contact.id)}">${avatarMarkup(contact, 'avatar', contact.displayName || contact.username)}<strong>${escapeHtml(contact.displayName || contact.username)}</strong><span>@${escapeHtml(contact.username || '')}</span></label>`).join('');
}
async function createGroup(name, selectedIds) {
  const title = name.trim();
  if (title.length < 2) throw new Error('O nome do grupo precisa ter pelo menos 2 caracteres.');
  if (!selectedIds.length) throw new Error('Escolha pelo menos um contato para o grupo.');
  const selected = contacts.filter(contact => selectedIds.includes(contact.uid || contact.id));
  const membersData = [{ uid: currentUser.uid, username: currentProfile.username, displayName: currentProfile.displayName, photoURL: currentProfile.photoURL || '' }, ...selected.map(contact => ({ uid: contact.uid || contact.id, username: contact.username, displayName: contact.displayName || contact.username, photoURL: contact.photoURL || '' }))];
  const id = `group_${crypto.randomUUID()}`;
  if (demoMode) {
    const chat = { id, type: 'group', title, members: membersData.map(m => m.uid), membersData, createdBy: currentUser.uid, createdAt: Date.now(), lastMessageAt: Date.now(), lastMessage: 'Grupo criado', hiddenFor: [] };
    demoState.chats.push(chat);
    demoState.messages[id] = [];
    saveDemoState();
    chats = demoState.chats.filter(item => item.members.includes(currentUser.uid) && !(item.hiddenFor || []).includes(currentUser.uid));
    openChat(id);
    renderChatList();
  } else {
    const newGroup = { id, type: 'group', title, members: membersData.map(m => m.uid), membersData, createdBy: currentUser.uid, createdAt: new Date(), lastMessageAt: new Date(), lastMessage: 'Grupo criado', hiddenFor: [] };
    await fb.setDoc(fb.doc(db, 'chats', id), { ...newGroup, createdAt: fb.serverTimestamp(), lastMessageAt: fb.serverTimestamp() });
    chats = [newGroup, ...chats.filter(item => item.id !== id)];
    openChat(id);
  }
}
async function deleteActiveChat() {
  if (!activeChat) return;
  const accepted = window.confirm(`Excluir a conversa "${chatTitle(activeChat)}" da sua lista? As outras pessoas continuarão vendo as mensagens.`);
  if (!accepted) return;
  try {
    if (demoMode) {
      const chat = demoState.chats.find(item => item.id === activeChat.id);
      if (chat) chat.hiddenFor = [...(chat.hiddenFor || []), currentUser.uid];
      saveDemoState();
      loadDemoData();
    } else {
      await fb.updateDoc(fb.doc(db, 'chats', activeChat.id), { hiddenFor: fb.arrayUnion(currentUser.uid) });
    }
    showToast('Conversa removida da sua lista.');
    showWelcome();
  } catch (error) { showToast(`Não foi possível excluir: ${error.message}`, true); }
}
async function signOut() {
  cleanListeners();
  if (!demoMode && auth) { try { await fb.signOut(auth); } catch {} }
  currentUser = null; currentProfile = null; activeChat = null; chats = []; contacts = []; messages = []; profileCache.clear();
  $('chatList').innerHTML = '';
  showAuth();
}
async function handleAuth(event) {
  event.preventDefault();
  const username = usernameClean($('authUsername').value);
  const displayName = $('displayNameInput').value.trim();
  const password = $('authPassword').value;
  $('authError').textContent = '';
  if (!/^[a-z0-9_.]{3,20}$/.test(username)) { $('authError').textContent = 'O usuário deve ter de 3 a 20 caracteres: letras, números, ponto ou _.'; return; }
  if (isSignup && displayName.length < 2) { $('authError').textContent = 'Digite seu nome ou apelido.'; return; }
  if (demoMode) {
    let profile = getDemoUserByUsername(username);
    if (isSignup) {
      if (profile) { $('authError').textContent = 'Esse nome de usuário já está em uso neste aparelho.'; return; }
      profile = createDemoUser(username, displayName);
    } else if (!profile) {
      $('authError').textContent = 'Esse perfil não existe neste aparelho. Clique em “Criar conta” para cadastrar.';
      return;
    }
    await enterApp({ uid: profile.uid }, profile);
    return;
  }
  try {
    const email = `${username}@altab.app`;
    if (isSignup) {
      const usernameRef = fb.doc(db, 'usernames', username);
      const credential = await fb.createUserWithEmailAndPassword(auth, email, password);
      try {
        await fb.runTransaction(db, async transaction => {
          const snap = await transaction.get(usernameRef);
          if (snap.exists()) throw new Error('Esse nome de usuário acabou de ser escolhido por outra pessoa.');
          transaction.set(usernameRef, { uid: credential.user.uid });
          transaction.set(fb.doc(db, 'users', credential.user.uid), { username, displayName, photoURL: '', createdAt: fb.serverTimestamp() });
        });
      } catch (error) {
        await fb.deleteUser(credential.user);
        throw error;
      }
      await enterApp(credential.user, { uid: credential.user.uid, username, displayName });
    } else {
      const credential = await fb.signInWithEmailAndPassword(auth, email, password);
      const profileSnap = await fb.getDoc(fb.doc(db, 'users', credential.user.uid));
      if (!profileSnap.exists()) throw new Error('Perfil não encontrado. Entre em contato com o suporte.');
      await enterApp(credential.user, { uid: credential.user.uid, ...profileSnap.data() });
    }
  } catch (error) {
    const message = error.code === 'auth/invalid-credential' ? 'Usuário ou senha incorretos.'
      : error.code === 'auth/email-already-in-use' ? 'Esse usuário já existe.'
      : error.code === 'auth/weak-password' ? 'A senha precisa ter pelo menos 6 caracteres.'
      : error.code === 'auth/network-request-failed' ? 'Sem conexão com a internet.'
      : error.message;
    $('authError').textContent = message;
  }
}
async function compressProfileImage(file) {
  if (!file || !file.type.startsWith('image/')) throw new Error('Escolha uma imagem válida.');
  if (file.size > 8 * 1024 * 1024) throw new Error('A foto precisa ter no máximo 8 MB.');
  const imageUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Não foi possível abrir essa imagem.'));
      img.src = imageUrl;
    });
    const maxSide = 640;
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Seu dispositivo não conseguiu processar a foto.');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    if (!blob) throw new Error('Não foi possível preparar a foto.');
    return new File([blob], `avatar-${Date.now()}.jpg`, { type: 'image/jpeg' });
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}
async function saveProfilePhoto(file) {
  if (!currentUser || !currentProfile) return;
  const photoFile = await compressProfileImage(file);
  let photoURL = '';
  if (demoMode) {
    if (photoFile.size > 900 * 1024) throw new Error('A foto ficou grande demais para o modo demonstração.');
    photoURL = await fileToDataUrl(photoFile);
    const storedUser = demoState.users.find(user => user.uid === currentUser.uid);
    if (storedUser) storedUser.photoURL = photoURL;
    saveDemoState();
  } else {
    const path = `users/${currentUser.uid}/profile/avatar-${Date.now()}.jpg`;
    const uploadRef = fb.ref(storage, path);
    const uploaded = await fb.uploadBytes(uploadRef, photoFile, { contentType: 'image/jpeg' });
    photoURL = await fb.getDownloadURL(uploaded.ref);
    await fb.updateDoc(fb.doc(db, 'users', currentUser.uid), { photoURL });
  }
  currentProfile = { ...currentProfile, photoURL };
  profileCache.set(currentUser.uid, currentProfile);
  setCurrentProfile(currentProfile);
  if (demoMode) {
    for (const chat of demoState.chats) {
      chat.membersData = (chat.membersData || []).map(member => member.uid === currentUser.uid ? { ...member, photoURL } : member);
    }
    saveDemoState();
  }
  if (activeChat?.membersData) {
    activeChat.membersData = activeChat.membersData.map(member => member.uid === currentUser.uid ? { ...member, photoURL } : member);
    renderMessages();
  }
  renderChatList();
  showToast('Foto de perfil atualizada.');
}
async function removeProfilePhoto() {
  if (!currentUser || !currentProfile?.photoURL) return;
  try {
    if (demoMode) {
      const storedUser = demoState.users.find(user => user.uid === currentUser.uid);
      if (storedUser) storedUser.photoURL = '';
      saveDemoState();
    } else {
      await fb.updateDoc(fb.doc(db, 'users', currentUser.uid), { photoURL: '' });
    }
    currentProfile = { ...currentProfile, photoURL: '' };
    profileCache.set(currentUser.uid, currentProfile);
    setCurrentProfile(currentProfile);
    if (demoMode) {
      for (const chat of demoState.chats) {
        chat.membersData = (chat.membersData || []).map(member => member.uid === currentUser.uid ? { ...member, photoURL: '' } : member);
      }
      saveDemoState();
    }
    if (activeChat?.membersData) {
      activeChat.membersData = activeChat.membersData.map(member => member.uid === currentUser.uid ? { ...member, photoURL: '' } : member);
      renderMessages();
    }
    renderChatList();
    showToast('Foto de perfil removida.');
  } catch (error) { showToast(`Não foi possível remover a foto: ${error.message}`, true); }
}
async function handleMediaFile(file, input) {
  if (!file) return;
  const type = mediaType(file);
  if (!type) { showToast('Escolha uma foto, vídeo ou áudio.', true); return; }
  try { await sendMessage({ type, file }); }
  catch (error) { showToast(`Falha ao enviar mídia: ${error.message}`, true); }
  finally { if (input) input.value = ''; }
}
async function toggleRecording() {
  if (recorder && recorder.state === 'recording') { recorder.stop(); return; }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { showToast('Gravação de áudio não está disponível neste dispositivo.', true); return; }
  try {
    recorderStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    mediaChunks = [];
    const preferredTypes = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'];
    const selectedType = preferredTypes.find(type => MediaRecorder.isTypeSupported?.(type));
    recorder = selectedType ? new MediaRecorder(recorderStream, { mimeType: selectedType }) : new MediaRecorder(recorderStream);
    recorder.ondataavailable = event => { if (event.data.size) mediaChunks.push(event.data); };
    recorder.onstop = async () => {
      const blob = new Blob(mediaChunks, { type: recorder.mimeType || 'audio/webm' });
      recorderStream?.getTracks().forEach(track => track.stop());
      recorderStream = null;
      $('recordButton').classList.remove('recording');
      $('recordingStatus').textContent = '';
      if (blob.size) {
        const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm';
        const file = new File([blob], `audio-${Date.now()}.${ext}`, { type: blob.type });
        await sendMessage({ type: 'audio', file });
      }
    };
    recorder.start();
    $('recordButton').classList.add('recording');
    $('recordingStatus').textContent = 'Gravando áudio · clique para parar';
    showToast('Gravação iniciada. Clique no botão de áudio para enviar.');
  } catch (error) { showToast(`Não foi possível acessar o microfone: ${error.message}`, true); }
}

// Eventos da interface
$('authForm').addEventListener('submit', handleAuth);
$('authSwitchButton').addEventListener('click', () => setAuthMode(!isSignup));
$('addContactButton').addEventListener('click', () => { $('contactUsername').value = ''; $('contactError').textContent = ''; openModal('contactModal'); });
$('welcomeAddContact').addEventListener('click', () => $('addContactButton').click());
$('newGroupButton').addEventListener('click', () => { $('groupNameInput').value = ''; $('groupError').textContent = ''; renderGroupContactOptions(); openModal('groupModal'); });
$('welcomeNewGroup').addEventListener('click', () => $('newGroupButton').click());
$('profileButton').addEventListener('click', () => openModal('profileModal'));
$('changeProfilePhotoButton').addEventListener('click', () => $('profilePhotoInput').click());
$('profilePhotoInput').addEventListener('change', async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  $('changeProfilePhotoButton').disabled = true;
  $('changeProfilePhotoButton').textContent = 'Salvando foto...';
  try { await saveProfilePhoto(file); }
  catch (error) { showToast(error.message || 'Não foi possível salvar a foto.', true); }
  finally {
    $('changeProfilePhotoButton').disabled = false;
    $('changeProfilePhotoButton').textContent = 'Escolher foto de perfil';
    event.target.value = '';
  }
});
$('removeProfilePhotoButton').addEventListener('click', removeProfilePhoto);
$('switchAccountButton').addEventListener('click', signOut);
$('contactForm').addEventListener('submit', async event => {
  event.preventDefault(); $('contactError').textContent = '';
  try {
    const profile = await addContact($('contactUsername').value);
    closeModal('contactModal');
    showToast(`@${profile.username} foi adicionado aos seus contatos.`);
    await startDirectChat(profile);
  } catch (error) { $('contactError').textContent = error.message; }
});
$('groupForm').addEventListener('submit', async event => {
  event.preventDefault(); $('groupError').textContent = '';
  const selected = [...$('groupContactList').querySelectorAll('input:checked')].map(input => input.value);
  try { await createGroup($('groupNameInput').value, selected); closeModal('groupModal'); showToast('Grupo criado com sucesso.'); }
  catch (error) { $('groupError').textContent = error.message; }
});
$('sendButton').addEventListener('click', () => sendMessage({ text: $('messageInput').value }));
$('messageInput').addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); sendMessage({ text: $('messageInput').value }); } });
$('attachButton').addEventListener('click', () => $('mediaInput').click());
$('mediaInput').addEventListener('change', event => handleMediaFile(event.target.files?.[0], event.target));
$('cameraButton').addEventListener('click', () => {
  if (!activeChat) { showToast('Abra uma conversa antes de tirar uma foto.', true); return; }
  $('cameraInput').click();
});
$('cameraInput').addEventListener('change', event => handleMediaFile(event.target.files?.[0], event.target));
$('viewOnceToggle').addEventListener('click', () => {
  viewOnceEnabled = !viewOnceEnabled;
  $('viewOnceToggle').classList.toggle('active', viewOnceEnabled);
  $('viewOnceToggle').setAttribute('aria-pressed', String(viewOnceEnabled));
  showToast(viewOnceEnabled ? 'Visualização única ativada para a próxima mensagem.' : 'Visualização única desativada.');
});
$('recordButton').addEventListener('click', toggleRecording);
$('deleteChatButton').addEventListener('click', deleteActiveChat);
$('chatInfoButton').addEventListener('click', () => {
  if (!activeChat) return;
  if (activeChat.type === 'group') {
    const names = (activeChat.membersData || []).map(member => `${member.displayName || member.username} (@${member.username})`).join('\n');
    window.alert(`Grupo: ${activeChat.title}\n\nParticipantes:\n${names}`);
  } else {
    const peer = peerFor(activeChat);
    window.alert(`Conversa privada\n\nNome: ${peer.displayName || peer.username}\nUsuário: @${peer.username || 'desconhecido'}`);
  }
});
$('searchChats').addEventListener('input', renderChatList);
$('closeViewOnce').addEventListener('click', () => { closeModal('viewOnceModal'); $('viewOnceContent').innerHTML = ''; singleViewSession = null; });
document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => closeModal(button.dataset.close)));
document.querySelectorAll('.modal-backdrop').forEach(backdrop => backdrop.addEventListener('mousedown', event => { if (event.target === backdrop && backdrop.id !== 'authModal') closeModal(backdrop.id); }));
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); $('searchChats').focus(); }
  if (event.key === 'Escape' && !$('viewOnceModal').classList.contains('hidden')) $('closeViewOnce').click();
});

async function boot() {
  loadDemoState();
  if (FIREBASE_CONFIGURED) {
    demoMode = false;
    try {
      await initializeFirebase();
      updateConnection();
      showAuth();
    } catch (error) {
      demoMode = true;
      showAuth();
      showToast('Não foi possível iniciar o modo online. A demonstração local foi ativada.', true);
      console.error(error);
    }
  } else {
    demoMode = true;
    updateConnection();
    $('passwordGroup')?.classList.add('hidden');
    $('authPassword').required = false;
    showAuth();
  }
}
boot();
