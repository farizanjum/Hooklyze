// The registrar hosts DNS. Pages terminates TLS for the external hostname and
// calls the application through a private, same-account service binding.
export default {
  fetch(request, env) {
    return env.HOOKLYZE.fetch(request);
  },
};
