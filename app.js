const SUPABASE_URL = "https://qdpftsanpgcelzmgmjad.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFkcGZ0c2FucGdjZWx6bWdtamFkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY4MjE0MjEsImV4cCI6MjExMjM5NzQyMX0.HEf7k_KoIXHoaoYgs-uqUMu-6ZIAI_5klsy-Eolbxck";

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
  const errorBox = document.getElementById("chatError");
  if (errorBox) errorBox.textContent = message;
}

async function startChat() {
  if (searching) return;

  const nickname = document.getElementById("nickname").value.trim();
  const campus = document.getElementById("campus").value;
  const gender = document.getElementById("gender").value;
  const preference = document.getElementById("preference").value;
  const adult = document.getElementById("adult").checked;

  if (!nickname) return showStatus("Enter a nickname first.");
  if (!adult) return showStatus("You must confirm that you are 18 or older.");

  if (startButton) startButton.disabled = true;
  searching = true;
  showStatus("Connecting to FATIMANON...");

  const { data: authData, error: authError } =
    await supabaseClient.auth.signInAnonymously();

  if (authError) {
    searching = false;
    if (startButton) startButton.disabled = false;
    return showStatus("Connection error: " + authError.message);
  }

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

  if (profileError) {
    searching = false;
    if (startButton) startButton.disabled = false;
    return showStatus("Profile error: " + profileError.message);
  }

  showStatus("Looking for someone...");
  await findMatch();
}

async function findMatch() {
  if (!searching) return;

  const { data, error } = await supabaseClient.rpc(
    "find_fatimanon_match"
  );

  if (error) {
    searching = false;
    if (startButton) startButton.disabled = false;
    return showStatus("Matching error: " + error.message);
  }

  if (data && data.length > 0) {
    searching = false;

    currentConversation = data[0].conversation_id;
    partnerId = data[0].partner_id;

    if (startButton) startButton.disabled = false;

    await showChat();
    return;
  }

  showStatus("No match yet. Waiting for another person...");
  searchTimer = setTimeout(findMatch, 2500);
}

function addMessage(message, mine) {
  if (displayedMessages.has(message.id)) return;
  displayedMessages.add(message.id);

  const area = document.getElementById("chatMessages");
  if (!area) return;

  const bubble = document.createElement("div");
  bubble.textContent = message.content;

  bubble.style.cssText = `
    padding: 11px 14px;
    margin: 8px 0;
    border-radius: 12px;
    max-width: 80%;
    overflow-wrap: anywhere;
    background: ${mine ? "#d9f5df" : "#eeeeee"};
    align-self: ${mine ? "flex-end" : "flex-start"};
  `;

  area.appendChild(bubble);
  area.scrollTop = area.scrollHeight;
}

async function showChat() {
  displayedMessages.clear();

  if (chatSubscription) {
    await supabaseClient.removeChannel(chatSubscription);
    chatSubscription = null;
  }

  const { data: partner, error: partnerError } =
    await supabaseClient
      .from("profiles")
      .select("nickname")
      .eq("id", partnerId)
      .single();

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
        <button id="nextButton">↗</button>
        <button id="endButton">✕</button>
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
           style="color:#c0392b;font-size:13px;padding:4px;">
      </div>

      <div class="chat-input-area">
        <input
          id="messageInput"
          maxlength="2000"
          placeholder="Say hi!"
        >
        <button id="sendButton">➤</button>
      </div>

      <div class="chat-footer">
        Anonymous chat · FATIMANON
      </div>
    </div>
  `;

  document.body.appendChild(screen);

  const nicknameElement =
    document.getElementById("partnerNickname");

  if (!partnerError && partner?.nickname) {
    nicknameElement.textContent = partner.nickname;
  } else {
    nicknameElement.textContent = "Anonymous";
  }

  document.getElementById("sendButton").onclick = sendMessage;

  document.getElementById("messageInput").onkeydown = event => {
    if (event.key === "Enter") sendMessage();
  };

  document.getElementById("nextButton").addEventListener("click", (event) => {
  event.preventDefault();
  nextChat();
});

document.getElementById("endButton").addEventListener("click", (event) => {
  event.preventDefault();
  endChat();
});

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

  const { data, error } = await supabaseClient
    .from("messages")
    .select("id,sender_id,content,created_at")
    .eq("conversation_id", currentConversation)
    .order("created_at");

  if (error) {
    showChatError("Could not load messages: " + error.message);
    return;
  }

  data.forEach(message => {
    addMessage(
      message,
      message.sender_id === currentUser.id
    );
  });
}

async function sendMessage() {
  const input = document.getElementById("messageInput");
  const button = document.getElementById("sendButton");

  if (!input || !button) return;

  const content = input.value.trim();

  if (!content || !currentConversation || !currentUser) return;

  button.disabled = true;
  showChatError("");

  const { error } = await supabaseClient
    .from("messages")
    .insert({
      conversation_id: currentConversation,
      sender_id: currentUser.id,
      content: content
    });

  button.disabled = false;

  if (error) {
    showChatError("Message failed: " + error.message);
    return;
  }

  input.value = "";
  input.focus();
}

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

async function nextChat() {
  if (searching) return;

  searching = false;
  clearTimeout(searchTimer);

  await leaveCurrentChat();

  searching = true;
  showStatus("Finding your next match...");

  await findMatch();
}

async function endChat() {
  searching = false;
  clearTimeout(searchTimer);

  await leaveCurrentChat();

  if (startButton) startButton.disabled = false;

  showStatus("Chat ended. You can start again whenever you're ready.");
}

window.addEventListener("pagehide", () => {
  clearTimeout(searchTimer);
});
