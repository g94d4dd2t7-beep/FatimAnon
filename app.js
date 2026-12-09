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
  showStatus("You've been matched! Say hello.");

  const main = document.querySelector("main");
  const oldPanel = document.getElementById("chatPanel");
  if (oldPanel) oldPanel.remove();

  const panel = document.createElement("section");
  panel.id = "chatPanel";
  panel.style.cssText = `
    margin-top: 20px;
    padding: 15px;
    border: 1px solid #ddd;
    border-radius: 14px;
    background: white;
  `;

  panel.innerHTML = `
    <h2>You're connected!</h2>
    <div id="chatMessages" style="
      display:flex;
      flex-direction:column;
      height:280px;
      overflow-y:auto;
      padding:10px;
      background:#f7f7f7;
      border-radius:10px;
    "></div>
    <div style="display:flex;gap:8px;margin-top:10px;">
      <input id="messageInput" maxlength="2000"
        placeholder="Type a message..." style="flex:1;min-width:0;">
      <button id="sendButton">Send</button>
    </div>
    <div style="display:flex;gap:8px;margin-top:12px;">
      <button id="nextButton">NEXT</button>
      <button id="endButton">END CHAT</button>
    </div>
  `;

  main.appendChild(panel);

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

async function sendMessage() {
  const input = document.getElementById("messageInput");
  const content = input.value.trim();

  if (!content || !currentConversation || !currentUser) return;

  document.getElementById("sendButton").disabled = true;

  const { error } = await supabaseClient
    .from("messages")
    .insert({
      conversation_id: currentConversation,
      sender_id: currentUser.id,
      content
    });

  document.getElementById("sendButton").disabled = false;

  if (error) {
    showStatus("Message error: " + error.message);
    return;
  }

  input.value = "";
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

  const panel = document.getElementById("chatPanel");
  if (panel) panel.remove();
}

async function nextChat() {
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
