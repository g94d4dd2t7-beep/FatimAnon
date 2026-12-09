// ==========================================
// FATIMANON - SUPABASE CONNECTION
// ==========================================

const SUPABASE_URL = "https://qdpftsanpgcelzmgmjad.supabase.co";
const SUPABASE_KEY = "sb_publishable_oCceHbfXjMc1kGKsdRAOoA_l4hM-q2o";

const supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_KEY,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false
    }
  }
);

// ==========================================
// APP VARIABLES
// ==========================================

let currentUser = null;
let currentConversation = null;
let partnerId = null;
let chatSubscription = null;
let searching = false;
let searchTimer = null;
let displayedMessages = new Set();

const status = document.getElementById("status");
const startButton = document.querySelector(
  "button[onclick='startChat()']"
);

function showStatus(message) {
  if (status) status.textContent = message;
}

function showChatError(message) {
  const box = document.getElementById("chatError");
  if (box) box.textContent = message;
}

// ==========================================
// START CHAT
// ==========================================

async function startChat() {
  if (searching) return;

  const nickname = document.getElementById("nickname").value.trim();
  const campus = document.getElementById("campus").value;
  const gender = document.getElementById("gender").value;
  const preference = document.getElementById("preference").value;
  const adult = document.getElementById("adult").checked;

  if (!nickname) {
    return showStatus("Enter a nickname first.");
  }

  if (!adult) {
    return showStatus("You must confirm that you are 18 or older.");
  }

  if (startButton) startButton.disabled = true;

  searching = true;
  showStatus("Connecting to FATIMANON...");

  try {
    const { data: authData, error: authError } =
      await supabaseClient.auth.signInAnonymously();

    if (authError) throw authError;

    currentUser = authData.user;

    const { error: profileError } = await supabaseClient
      .from("profiles")
      .upsert({
        id: currentUser.id,
        nickname,
        campus,
        gender,
        preference,
        is_adult: true
      });

    if (profileError) throw profileError;

    showStatus("Looking for someone...");

    await findMatch();

  } catch (error) {
    searching = false;
    if (startButton) startButton.disabled = false;
    showStatus("Connection error: " + error.message);
  }
}

// ==========================================
// RANDOM MATCHMAKING
// ==========================================

async function findMatch() {
  if (!searching) return;

  try {
    const { data, error } = await supabaseClient.rpc(
      "find_fatimanon_match"
    );

    if (error) throw error;

    if (data && data.length > 0) {
      searching = false;

      currentConversation = data[0].conversation_id;
      partnerId = data[0].partner_id;

      if (startButton) startButton.disabled = false;

      await showChat();
      return;
    }

    showStatus("No match yet. Waiting for another person...");

    clearTimeout(searchTimer);
    searchTimer = setTimeout(findMatch, 2500);

  } catch (error) {
    searching = false;
    clearTimeout(searchTimer);

    if (startButton) startButton.disabled = false;

    showStatus("Matching error: " + error.message);
  }
}

// ==========================================
// DISPLAY MESSAGES
// ==========================================


function addMessage(message, mine) {
  if (!message.id || displayedMessages.has(message.id)) return;

  displayedMessages.add(message.id);

  const area = document.getElementById("chatMessages");
  if (!area) return;

  const welcome = area.querySelector(".chat-welcome");
  if (welcome) welcome.remove();

  const bubble = document.createElement("div");

  bubble.textContent = message.content;

  bubble.style.cssText = `
    display: block;
    width: fit-content;
    min-width: 44px;
    max-width: 80%;
    box-sizing: border-box;
    padding: 12px 16px;
    margin: 8px 0;
    border-radius: 18px;
    white-space: pre-wrap;
    word-break: normal;
    overflow-wrap: break-word;
    writing-mode: horizontal-tb;
    font-size: 16px;
    line-height: 1.5;
    background: ${mine ? "#d9f5df" : "#eeeeee"};
    align-self: ${mine ? "flex-end" : "flex-start"};
  `;

  area.appendChild(bubble);
  area.scrollTop = area.scrollHeight;
}


// ==========================================
// OPEN MATCHED CHAT
// ==========================================

async function showChat() {
  displayedMessages.clear();

  if (chatSubscription) {
    await supabaseClient.removeChannel(chatSubscription);
    chatSubscription = null;
  }

  document.getElementById("chatScreen")?.remove();

  const screen = document.createElement("div");
  screen.id = "chatScreen";

  screen.innerHTML = `
    <header class="chat-header">
      <div class="chat-profile">
        <div class="chat-avatar">👤</div>
        <div>
          <div class="chat-name" id="partnerNickname">
            Anonymous
          </div>
          <div class="chat-online">● ONLINE</div>
        </div>
      </div>

      <div class="chat-actions">
        <button type="button" id="nextButton">↗</button>
        <button type="button" id="endButton">✕</button>
      </div>
    </header>

    <div class="chat-notice">
      🔒 You are now connected anonymously.
    </div>

    <main class="chat-conversation" id="chatMessages">
      <div class="chat-welcome">
        You've been connected with a stranger.
        <br>Say hello!
      </div>
    </main>

    <div class="chat-bottom">
      <div id="chatError"
        style="color:#c0392b;font-size:13px;padding:5px;">
      </div>

      <div class="chat-input-area">
        <input
          id="messageInput"
          maxlength="2000"
          placeholder="Say hi!"
        >
        <button type="button" id="sendButton">➤</button>
      </div>

      <div class="chat-footer">
        Anonymous chat · FATIMANON
      </div>
    </div>
  `;

  document.body.appendChild(screen);

  // Get partner nickname
  const { data: partner, error: partnerError } =
    await supabaseClient
      .from("profiles")
      .select("nickname")
      .eq("id", partnerId)
      .single();

  const nicknameElement =
    document.getElementById("partnerNickname");

  if (!partnerError && partner) {
    nicknameElement.textContent = partner.nickname;
  }

  // Button events
  document.getElementById("sendButton")
    .addEventListener("click", sendMessage);

  document.getElementById("nextButton")
    .addEventListener("click", nextChat);

  document.getElementById("endButton")
    .addEventListener("click", endChat);

  document.getElementById("messageInput")
    .addEventListener("keydown", event => {
      if (event.key === "Enter") sendMessage();
    });

  // Real-time message subscription
  chatSubscription = supabaseClient
    .channel("chat-" + currentConversation)
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "messages",
        filter: "conversation_id=eq." + currentConversation
      },
      payload => {
        addMessage(
          payload.new,
          payload.new.sender_id === currentUser.id
        );
      }
    )
    .subscribe();

  // Load existing messages
  const { data, error } = await supabaseClient
    .from("messages")
    .select("id,sender_id,content,created_at")
    .eq("conversation_id", currentConversation)
    .order("created_at");

  if (error) {
    showChatError("Message loading error: " + error.message);
    return;
  }

  data.forEach(message => {
    addMessage(
      message,
      message.sender_id === currentUser.id
    );
  });
}

// ==========================================
// SEND MESSAGE
// ==========================================

async function sendMessage() {
  const input = document.getElementById("messageInput");
  const button = document.getElementById("sendButton");

  if (!input || !button) return;

  const content = input.value.trim();

  if (!content || !currentConversation || !currentUser) return;

  button.disabled = true;
  showChatError("");

  try {
    const { error } = await supabaseClient
      .from("messages")
      .insert({
        conversation_id: currentConversation,
        sender_id: currentUser.id,
        content
      });

    if (error) throw error;

    input.value = "";
    input.focus();

  } catch (error) {
    showChatError("Message failed: " + error.message);
  }

  button.disabled = false;
}

// ==========================================
// LEAVE CURRENT CHAT
// ==========================================

async function leaveCurrentChat() {
  if (chatSubscription) {
    await supabaseClient.removeChannel(chatSubscription);
    chatSubscription = null;
  }

  if (currentUser) {
    await supabaseClient
      .from("match_queue")
      .delete()
      .eq("user_id", currentUser.id);
  }

  currentConversation = null;
  partnerId = null;

  displayedMessages.clear();

  document.getElementById("chatScreen")?.remove();
}

// ==========================================
// NEXT PARTNER
// ==========================================

async function nextChat() {
  if (!currentConversation || searching) return;

  searching = false;
  clearTimeout(searchTimer);

  await leaveCurrentChat();

  searching = true;
  showStatus("Finding your next match...");

  await findMatch();
}

// ==========================================
// END CHAT
// ==========================================

async function endChat() {
  searching = false;

  clearTimeout(searchTimer);

  await leaveCurrentChat();

  if (startButton) startButton.disabled = false;

  showStatus(
    "Chat ended. You can start again whenever you're ready."
  );
}

// ==========================================
// CLEANUP
// ==========================================

window.addEventListener("pagehide", () => {
  clearTimeout(searchTimer);
});
