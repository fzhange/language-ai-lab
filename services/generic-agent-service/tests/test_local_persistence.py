import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.parse
import urllib.request
import uuid
from contextlib import contextmanager
from pathlib import Path


class LocalPersistenceTests(unittest.TestCase):
    def test_thread_checkpoint_store_and_private_mentor_history_survive_restart(self):
        root = Path(__file__).resolve().parents[1]
        config = json.loads((root / 'langgraph.json').read_text())
        config['dependencies'] = [str(root)]
        for key, value in config['graphs'].items():
            file, symbol = value.split(':')
            config['graphs'][key] = str(root / file) + ':' + symbol
        for section in ['auth', 'checkpointer', 'store']:
            if section in config and 'path' in config[section]:
                file, symbol = config[section]['path'].split(':')
                config[section]['path'] = str(root / file) + ':' + symbol
        config['env'] = {
            'OPENAI_API_KEY': 'test-local-model-secret',
            'OPENAI_BASE_URL': 'http://127.0.0.1:1/v1',
            'LANGSMITH_TRACING': 'false',
            'LANGCHAIN_TRACING_V2': 'false',
        }
        env = {key: value for key, value in os.environ.items()
               if not key.startswith(('LANGGRAPH_', 'LANGSMITH_', 'LANGCHAIN_',
                                      'OPENAI_', 'SUPABASE_', 'LANGGRAPH_PG_'))}
        env.update(PYTHONPATH=str(root), LANGSMITH_TRACING='false',
                   LANGCHAIN_TRACING_V2='false', LANGGRAPH_METRICS_ENABLED='false',
                   LANGGRAPH_LOGS_ENABLED='false')
        thread_id = str(uuid.uuid4())
        mentor_id = str(uuid.uuid4())
        first_question = {'id': str(uuid.uuid4()), 'content': 'Why use this tense?'}
        discarded_question = {'id': str(uuid.uuid4()), 'content': 'Search the notes for this tense.'}
        kept_question = {'id': str(uuid.uuid4()), 'content': 'What about yesterday?'}
        learner_a = str(uuid.uuid4())
        learner_b = str(uuid.uuid4())
        session_headers = {'X-Mentor-Auth': 'supabase', 'Authorization': 'Bearer test-session-a'}
        other_headers = {**session_headers, 'Authorization': 'Bearer test-session-b'}
        namespace = ['local-persistence-test']
        with tempfile.TemporaryDirectory(prefix='.local-server-test-', dir=root) as temporary:
            directory = Path(temporary)
            path = directory / 'langgraph.json'
            with socket.socket() as socket_:
                socket_.bind(('127.0.0.1', 0))
                port = socket_.getsockname()[1]
            base = f'http://127.0.0.1:{port}'
            config['env'].update(SUPABASE_URL=base, SUPABASE_ANON_KEY='test-anon-key')
            config['http']['app'] = './fixture_app.py:app'
            config['graphs']['english-mentor'] = './fixture_graph.py:make_english_mentor'
            (directory / 'fixture_app.py').write_text(f'''
from fastapi import Header, HTTPException
from http_api.app import app

@app.get('/auth/v1/user')
async def user(authorization: str = Header(''), apikey: str = Header('')):
    users = {{'Bearer test-session-a': {learner_a!r}, 'Bearer test-session-b': {learner_b!r}}}
    if apikey != 'test-anon-key' or authorization not in users:
        raise HTTPException(status_code=401)
    return {{'id': users[authorization]}}
''')
            (directory / 'fixture_graph.py').write_text('''
from langchain_core.messages import AIMessage
from assistants.english_mentor import agent

class Model:
    def bind_tools(self, tools):
        return self
    async def ainvoke(self, messages):
        questions = [message.content for message in messages if message.type == 'human']
        if questions[-1].startswith('Search the notes') and messages[-1].type == 'human':
            return AIMessage(content='', tool_calls=[{
                'name': 'search_knowledge', 'args': {'query': 'tense'}, 'id': 'test-search',
            }])
        return AIMessage(content='Context: ' + ' / '.join(questions))

def make_english_mentor():
    agent.get_chat_model = Model
    return agent.make_english_mentor()
''')
            path.write_text(json.dumps(config))
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

            def request(method, route, data=None, headers=None):
                body = json.dumps(data).encode() if data is not None else None
                req = urllib.request.Request(base + route, body,
                                             {'Content-Type': 'application/json', **(headers or {})}, method=method)
                with opener.open(req, timeout=10) as response:
                    if response.headers.get_content_type() == 'text/event-stream':
                        return response.read().decode()
                    return json.loads(response.read()) if response.status != 204 else None

            def ask(question, headers=session_headers):
                return request('POST', f'/threads/{mentor_id}/runs/stream', {
                    'assistant_id': 'english-mentor', 'input': {'question': question},
                    'stream_mode': ['messages-tuple', 'values'], 'multitask_strategy': 'reject',
                    'durability': 'sync', 'on_disconnect': 'cancel',
                }, headers)

            def remove(question, headers=session_headers):
                return request('POST', f'/threads/{mentor_id}/runs/wait', {
                    'assistant_id': 'english-mentor', 'input': {'delete_turn': question['id']},
                    'multitask_strategy': 'reject', 'durability': 'sync',
                }, headers)

            def history_title():
                history = request('POST', '/threads/search', {
                    'select': ['thread_id'], 'extract': {'first_question': 'values.messages[0].content'},
                }, session_headers)
                self.assertEqual([item['thread_id'] for item in history], [mentor_id])
                return history[0]['extracted']['first_question']

            @contextmanager
            def server():
                with (directory / 'server.log').open('w+') as log:
                    process = subprocess.Popen(
                        [sys.executable, str(root / '.venv/bin/langgraph'), 'dev',
                         '--config', str(path), '--host', '127.0.0.1', '--port', str(port),
                         '--no-browser', '--no-reload'],
                        cwd=directory, env=env, stdout=log, stderr=subprocess.STDOUT,
                    )
                    try:
                        for _ in range(60):
                            if process.poll() is not None:
                                log.seek(0)
                                self.fail('Isolated dev server failed to start:\n' + log.read())
                            try:
                                request('GET', '/ok')
                                break
                            except (OSError, urllib.error.URLError):
                                time.sleep(0.25)
                        else:
                            self.fail('Isolated dev server startup timed out')
                        yield
                    finally:
                        process.terminate()
                        try:
                            process.wait(timeout=15)
                        except subprocess.TimeoutExpired:
                            process.kill()
                            process.wait()
                            self.fail('Dev server did not shut down gracefully')

            with server():
                request('PUT', '/store/items', {
                    'namespace': namespace, 'key': 'prefs', 'value': {'language': 'Chinese'},
                })
                request('POST', '/threads', {
                    'thread_id': thread_id, 'metadata': {'graph_id': 'highlight-buddy'},
                })
                request('POST', f'/threads/{thread_id}/state', {
                    'values': {'messages': [{'type': 'human', 'content': 'Local test state'}]},
                    'as_node': '__start__',
                })
                state = request('GET', f'/threads/{thread_id}/state')
                self.assertEqual(state['values']['messages'][0]['content'], 'Local test state')

                created = request('POST', '/threads', {
                    'thread_id': mentor_id, 'if_exists': 'do_nothing',
                    'metadata': {'title': first_question['content'], 'mentor_owner': learner_b},
                }, session_headers)
                self.assertEqual(created['metadata']['mentor_owner'], learner_a)
                stream = ask(first_question)
                self.assertIn('event: values', stream)
                self.assertIn('Context: Why use this tense?', stream)
                self.assertNotIn('event: error', stream)
                self.assertIn('"type":"tool"', ask(discarded_question).replace(' ', ''))
                self.assertNotIn('event: error', ask(kept_question))

                for headers in ({}, other_headers):
                    self.assertNotIn(mentor_id, [item['thread_id'] for item in request('POST', '/threads/search', {}, headers)])
                    with self.assertRaises(urllib.error.HTTPError) as error:
                        request('GET', f'/threads/{mentor_id}/state', headers=headers)
                    self.assertEqual(error.exception.code, 404)
                    with self.assertRaises(urllib.error.HTTPError) as error:
                        ask(first_question, headers)
                    self.assertIn(error.exception.code, (403, 404))
                    with self.assertRaises(urllib.error.HTTPError) as error:
                        remove(discarded_question, headers)
                    self.assertIn(error.exception.code, (403, 404))
                with self.assertRaises(urllib.error.HTTPError) as error:
                    request('POST', '/threads/search', {}, {'X-Mentor-Auth': 'supabase', 'Authorization': 'Bearer invalid'})
                self.assertEqual(error.exception.code, 401)
                remaining = remove(discarded_question)['messages']
                self.assertEqual([item['type'] for item in remaining], ['human', 'ai', 'human', 'ai'])
                self.assertEqual([item['id'] for item in remaining if item['type'] == 'human'],
                                 [first_question['id'], kept_question['id']])
                self.assertEqual(remove(discarded_question)['messages'], remaining)

            snapshots = list((directory / '.langgraph_api').glob('*.pckl'))
            self.assertTrue(snapshots, 'Dev server must persist data locally')
            for snapshot in snapshots:
                self.assertNotIn(b'test-local-model-secret', snapshot.read_bytes())
                self.assertNotIn(b'test-session-a', snapshot.read_bytes())

            with server():
                self.assertEqual(request('GET', f'/threads/{thread_id}')['thread_id'], thread_id)
                state = request('GET', f'/threads/{thread_id}/state')
                self.assertEqual(state['values']['messages'][0]['content'], 'Local test state')
                history = request('POST', '/threads/search', {'select': ['thread_id', 'metadata']}, session_headers)
                self.assertEqual([item['thread_id'] for item in history], [mentor_id])
                state = request('GET', f'/threads/{mentor_id}/state', headers=session_headers)
                self.assertEqual(state['values']['messages'], remaining)
                self.assertEqual(history_title(), first_question['content'])

                stream = ask(first_question)
                self.assertIn('Context: Why use this tense?', stream)
                self.assertNotIn('event: error', stream)
                follow_up = {'id': str(uuid.uuid4()), 'content': 'And tomorrow?'}
                stream = ask(follow_up)
                self.assertIn('Context: Why use this tense? / What about yesterday? / And tomorrow?', stream)
                self.assertNotIn('event: error', stream)
                remove(first_question)
                self.assertEqual(history_title(), kept_question['content'])
                remove(kept_question)
                self.assertEqual(remove(follow_up), {'messages': []})
                self.assertEqual(remove(follow_up), {'messages': []})
                self.assertIsNone(history_title())
                self.assertIn('Context: And tomorrow?', ask(follow_up))
                query = urllib.parse.urlencode({'namespace': '.'.join(namespace), 'key': 'prefs'})
                item = request('GET', '/store/items?' + query)
                self.assertEqual(item['value'], {'language': 'Chinese'})
                request('DELETE', f'/threads/{thread_id}')
                request('DELETE', '/store/items', {'namespace': namespace, 'key': 'prefs'})


if __name__ == '__main__':
    unittest.main()
