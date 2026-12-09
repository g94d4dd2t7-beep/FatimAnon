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
let conversationSubscription = null;

let searching = false;
let searchTimer = null;
let matchCheckRunning = false;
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

  const nickname =
    document.getElementById("nickname").value.trim();

  const campus =
    document.getElementById("campus").value;

  const gender =
    document.getElementById("gender").value;

  const preference =
    document.getElementById("preference").value;

  const adult =
    document.getElementById("adult").checked;

  if (!nickname) {
    return showStatus("Enter a nickname first.");
  }

  if (nickname.length > 12) {
    return showStatus("Nickname must be 12 characters or fewer.");
  }

  if (!adult) {
    return showStatus("You must confirm that you are 18 or older.");
  }

  if (startButton) startButton.disabled = true;

  searching = true;
  matchCheckRunning = false;

  showStatus("Connecting to FATIMANON...");

  try {
    const { data: authData, error: authError } =
      await supabaseClient.auth.signInAnonymously();

    if (authError) throw authError;

    currentUser = authData.user;

    const { error: profileError } =
      await supabaseClient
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
// CHECK IF USER ALREADY HAS AN ACTIVE MATCH
// ==========================================

async function findExistingConversation() {
  if (!currentUser) return null;

  const { data, error } = await supabaseClient
    .from("conversations")
    .select("id,user_one,user_two,status")
    .eq("status", "active")
    .or(
      `user_one.eq.${currentUser.id},user_two.eq.${currentUser.id}`
    )
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;

  if (!data) return null;

  const otherUser =
    data.user_one === currentUser.id
      ? data.user_two
      : data.user_one;

  return {
    conversation_id: data.id,
    partner_id: otherUser
  };
}

// ==========================================
// OPEN A MATCH
// ==========================================

async function openMatchedConversation(match) {
  if (!match || !match.conversation_id || !match.partner_id) {
    return;
  }

  searching = false;
  clearTimeout(searchTimer);

  currentConversation = match.conversation_id;
  partnerId = match.partner_id;

  if (startButton) startButton.disabled = false;

  showStatus("Match found!");

  await showChat();
}

// ==========================================
// RANDOM MATCHMAKING
// ==========================================

async function findMatch() {
  if (!searching || !currentUser || matchCheckRunning) return;

  matchCheckRunning = true;

  try {
    // FIRST: CHECK WHETHER SOMEONE ALREADY MATCHED THIS USER.

    const existingMatch = await findExistingConversation();

    if (existingMatch) {
      matchCheckRunning = false;
      await openMatchedConversation(existingMatch);
      return;
    }

    // SECOND: TRY TO FIND A NEW MATCH.

    const { data, error } =
      await supabaseClient.rpc("find_fatimanon_match");

    if (error) throw error;

    // IF THE MATCHMAKING FUNCTION RETURNS A MATCH.

    if (data && (Array.isArray(data) ? data.length > 0 : data.conversation_id)) {
      const match = Array.isArray(data) ? data[0] : data;

      matchCheckRunning = false;

      await openMatchedConversation({
        conversation_id: match.conversation_id,
        partner_id: match.partner_id
      });

      return;
    }

    // THIRD: CHECK AGAIN.
    // THIS CATCHES A MATCH CREATED BY THE OTHER USER
    // WHILE OUR MATCHMAKING FUNCTION WAS RUNNING.

    const secondCheck = await findExistingConversation();

    if (secondCheck) {
      matchCheckRunning = false;
      await openMatchedConversation(secondCheck);
      return;
    }

    showStatus("No match yet. Waiting for another person...");

    matchCheckRunning = false;

    clearTimeout(searchTimer);

    searchTimer = setTimeout(findMatch, 2000);

  } catch (error) {
    matchCheckRunning = false;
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
    overflow-wrap: anywhere;
    writing-mode: horizontal-tb;
    font-family: Arial, sans-serif;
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

  if (conversationSubscription) {
    await supabaseClient.removeChannel(conversationSubscription);
    conversationSubscription = null;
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
      <div
        id="chatError"
        style="color:#c0392b;font-size:13px;padding:5px;">
      </div>

      <div class="chat-input-area">
        <input
          id="messageInput"
          maxlength="2000"
          placeholder="Say hi!"
        >

        <button type="button" id="sendButton">
          ➤
        </button>
      </div>

      <div class="chat-footer">
        Anonymous chat · FATIMANON
      </div>
    </div>
  `;

  document.body.appendChild(screen);

  // GET PARTNER NICKNAME

  const { data: partner, error: partnerError } =
    await supabaseClient
      .from("profiles")
      .select("nickname")
      .eq("id", partnerId)
      .single();

  if (partnerError) {
    showChatError("Nickname error: " + partnerError.message);
  } else if (partner) {
    document.getElementById("partnerNickname").textContent =
      partner.nickname;
  }

  // BUTTON EVENTS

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

  // REAL-TIME MESSAGES

  chatSubscription = supabaseClient
    .channel("messages-" + currentConversation)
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

  // LISTEN FOR PARTNER ENDING OR SKIPPING

  conversationSubscription = supabaseClient
    .channel("conversation-" + currentConversation)
    .on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "conversations",
        filter: "id=eq." + currentConversation
      },
      async payload => {
        if (
          payload.new.status !== "active" &&
          payload.new.ended_by !== currentUser.id &&
          currentConversation === payload.new.id
        ) {
          const reason = payload.new.status;

          searching = false;
          clearTimeout(searchTimer);

          await leaveCurrentChat();

          showStatus(
            reason === "skipped"
              ? "Your partner skipped to another match."
              : "Your partner ended the chat."
          );

          if (startButton) startButton.disabled = false;
        }
      }
    )
    .subscribe();

  // LOAD PREVIOUS MESSAGES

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
// FINISH SHARED CONVERSATION
// ==========================================

async function finishConversation(reason) {
  if (!currentConversation) return false;

  const { error } = await supabaseClient.rpc(
    "finish_fatimanon_conversation",
    {
      p_conversation_id: currentConversation,
      p_reason: reason
    }
  );

  if (error) {
    showChatError("Could not end chat: " + error.message);
    return false;
  }

  return true;
}

// ==========================================
// LEAVE CURRENT CHAT
// ==========================================

async function leaveCurrentChat() {
  if (chatSubscription) {
    await supabaseClient.removeChannel(chatSubscription);
    chatSubscription = null;
  }

  if (conversationSubscription) {
    await supabaseClient.removeChannel(conversationSubscription);
    conversationSubscription = null;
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

  const nextButton = document.getElementById("nextButton");
  const endButton = document.getElementById("endButton");

  if (nextButton) nextButton.disabled = true;
  if (endButton) endButton.disabled = true;

  clearTimeout(searchTimer);

  const success = await finishConversation("skipped");

  if (!success) {
    if (nextButton) nextButton.disabled = false;
    if (endButton) endButton.disabled = false;
    return;
  }

  await leaveCurrentChat();

  searching = true;
  showStatus("Finding your next match...");

  await findMatch();
}

// ==========================================
// END CHAT
// ==========================================

async function endChat() {
  if (!currentConversation) return;

  const nextButton = document.getElementById("nextButton");
  const endButton = document.getElementById("endButton");

  if (nextButton) nextButton.disabled = true;
  if (endButton) endButton.disabled = true;

  searching = false;
  clearTimeout(searchTimer);

  const success = await finishConversation("ended");

  if (!success) {
    if (nextButton) nextButton.disabled = false;
    if (endButton) endButton.disabled = false;
    return;
  }

  await leaveCurrentChat();

  if (startButton) startButton.disabled = false;

  showStatus(
    "Chat ended. You can start again whenever you're ready."
  );
}

// ==========================================
// PAGE CLEANUP
// ==========================================

window.addEventListener("pagehide", () => {
  clearTimeout(searchTimer);
});
