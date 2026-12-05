use serde_json::Value;

fn equal(a: &Value, b: &Value) -> bool {
	match (a, b) {
		(Value::Number(x), Value::Number(y)) => {
			if x.is_f64() || y.is_f64() {
				x.as_f64() == y.as_f64()
			} else {
				x == y
			}
		}
		(Value::Array(x), Value::Array(y)) => {
			x.len() == y.len() && x.iter().zip(y).all(|(a, b)| equal(a, b))
		}
		(Value::Object(x), Value::Object(y)) => {
			x.len() == y.len() && x.iter().all(|(k, v)| y.get(k).is_some_and(|w| equal(v, w)))
		}
		_ => a == b,
	}
}

#[test]
fn shared_parse_corpus() {
	let cases: Vec<Value> = serde_json::from_str(include_str!("../../tests/parse.json")).unwrap();
	assert!(!cases.is_empty());
	for case in cases {
		let id = case["id"].as_str().unwrap();
		let actual = jhon::parse(case["input"].as_str().unwrap());
		if case["error"] == true {
			assert!(actual.is_err(), "{id}: expected rejection, got {actual:?}");
		} else {
			let actual = actual.unwrap_or_else(|err| panic!("{id}: {err}"));
			assert!(equal(&case["value"], &actual), "{id}: got {actual:?}");
		}
	}
}
