const SUPABASE_URL = "https://qdpftsanpgcelzmgmjad.supabase.co";
const SUPABASE_KEY = "sb_publishable_oCceHbfXjMc1kGKsdRAOoA_l4hM-q2o";

const supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_KEY
);

async function startChat() {
  const nickname = document.getElementById("nickname").value.trim();
  const campus = document.getElementById("campus").value;
  const gender = document.getElementById("gender").value;
  const preference = document.getElementById("preference").value;
  const adult = document.getElementById("adult").checked;
  const status = document.getElementById("status");

  if (!nickname) {
    status.textContent = "Please enter a nickname.";
    return;
  }

  if (!adult) {
    status.textContent = "You must confirm that you are 18 or older.";
    return;
  }

  status.textContent = "Connecting...";

  const { data: authData, error: authError } =
    await supabaseClient.auth.signInAnonymously();

  if (authError) {
    status.textContent = "Connection failed: " + authError.message;
    return;
  }

  const user = authData.user;

  const { error } = await supabaseClient
    .from("profiles")
    .upsert({
      id: user.id,
      nickname,
      campus,
      gender,
      preference,
      is_adult: adult
    });

  if (error) {
    status.textContent = "Profile error: " + error.message;
    return;
  }

  status.textContent = "Profile saved! Welcome to FATIMANON, " + nickname;
}
