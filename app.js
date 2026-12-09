function startChat() {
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

  status.textContent = "Profile saved!";

  const profile = {
    nickname,
    campus,
    gender,
    preference
  };

  localStorage.setItem("fatimanonProfile", JSON.stringify(profile));

  alert(
    "Welcome to FATIMANON, " + nickname +
    "!\n\nYour preferences:\n" +
    campus + "\n" + preference
  );
}
