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

let currentUser = null;
let currentConversation = null;
let chatSubscription = null;
let searching = false;
let searchTimer = null;

const status = document.getElementById("status");
const startButton = document.querySelector("button[onclick='startChat()']");

function showStatus(message) {
  status.textContent = message;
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

  showStatus("Looking for someone with compatible preferences...");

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
    if (startButton) startButton.disabled = false;
    showChat();
    return;
  }

  showStatus("No match yet. Waiting for another person...");
  searchTimer = setTimeout(findMatch, 2500);
}

function addMessage(message, mine) {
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
  showStatus("You've been matched!");

  document.getElementById("chatScreen")?.remove();

  const screen = document.createElement("div");
  screen.id = "chatScreen";

  screen.innerHTML = `
    <header class="chat-header">
      <div class="chat-profile">
        <div class="chat-avatar">👤</div>
        <div>
          <div class="chat-name">FATIMANON USER</div>
          <div class="chat-online">● ONLINE</div>
        </div>
      </div>

      <div class="chat-actions">
        <button id="nextButton" title="Next">↗</button>
        <button id="endButton" title="End">✕</button>
      </div>
    </header>

    <div class="chat-notice">
      <span>🔒</span>
      You are now connected anonymously.
    </div>

    <main class="chat-conversation" id="chatMessages">
      <div class="chat-welcome">
        You've been connected with a stranger.
        <br>Say hello!
      </div>
    </main>

    <div class="chat-bottom">
      <div class="chat-suggestions">
        <span>🎲 Icebreaker</span>
        <span>What's something you love?</span>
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

  document.getElementById("sendButton").onclick = sendMessage;

  document.getElementById("messageInput").onkeydown = event => {
    if (event.key === "Enter") sendMessage();
  };

  document.getElementById("nextButton").onclick = nextChat;
  document.getElementById("endButton").onclick = endChat;

  if (chatSubscription) {
    await supabaseClient.removeChannel(chatSubscription);
  }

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
    showStatus("Could not load messages: " + error.message);
    return;
  }

  data.forEach(message => {
    addMessage(message, message.sender_id === currentUser.id);
  });
}
